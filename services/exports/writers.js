// Writes an export as Excel, CSV or a printable page for PDF (step P8.8).
// Excel: title row with the hotel name (and logo when it can be fetched), the filters and the export time, a bold frozen
// header, column widths, real dates in the hotel timezone, amounts as numbers in the hotel currency, a totals row,
// coloured status cells, Excel filters on, and a second sheet "Filters".
// CSV: UTF-8 marker, every field quoted, formula-injection safe.
// PDF: a branded page the staff member's browser prints or saves as PDF, so Urdu is shaped correctly with a Nastaliq font.
const ExcelJS = require("exceljs");
const axios = require("axios");

const DAY = /^\d{4}-\d{2}-\d{2}/;
const STATUS_FILL = {
  confirmed: "FFDCFCE7", checked_in: "FFDCFCE7", completed: "FFDCFCE7", paid: "FFDCFCE7", verified: "FFDCFCE7", advance_received: "FFDCFCE7", sent: "FFDCFCE7",
  pending: "FFFEF3C7", unpaid: "FFFEF3C7", proof_received: "FFFEF3C7", verifying: "FFFEF3C7", inquiry: "FFFEF3C7",
  cancelled: "FFFEE2E2", no_show: "FFFEE2E2", rejected: "FFFEE2E2", failed: "FFFEE2E2", payment_declined: "FFFEE2E2", no_booking: "FFFEE2E2",
};

// A calendar day ("2026-09-05" or a stored booking date) stays that day; a moment is shown as the hotel's wall clock.
const wallClock = (date, timeZone) => {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-GB", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false,
  }).formatToParts(date).map((part) => [part.type, part.value]));
  return new Date(Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour) % 24, Number(parts.minute), Number(parts.second)));
};
const asDay = (value) => {
  if (!value) return null;
  if (typeof value === "string" && DAY.test(value)) return new Date(`${value.slice(0, 10)}T00:00:00.000Z`);
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
};
const asMoment = (value, timeZone) => {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : wallClock(date, timeZone);
};
const pad = (number) => String(number).padStart(2, "0");
const dayText = (date) => (date ? `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}` : "");
const momentText = (date) => (date ? `${dayText(date)} ${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}` : "");

// The value of one cell, ready for Excel (dates and numbers stay typed) or as text (CSV and PDF).
const typedValue = (column, raw, { timeZone, maskPhone }) => {
  switch (column.type) {
    case "day": return asDay(raw);
    case "datetime": return asMoment(raw, timeZone);
    case "money":
    case "number": return raw === null || raw === undefined || raw === "" || Number.isNaN(Number(raw)) ? null : Number(raw);
    case "phone": return maskPhone(String(raw || ""));
    default: return raw === null || raw === undefined ? "" : String(raw);
  }
};
const textValue = (column, value, currency) => {
  if (value === null || value === undefined) return "";
  if (column.type === "day") return dayText(value);
  if (column.type === "datetime") return momentText(value);
  if (column.type === "money") return `${currency ? `${currency} ` : ""}${Number(value).toLocaleString("en-PK")}`;
  if (column.type === "number") return String(value);
  return String(value);
};

const summable = (column) => column.type === "money" || column.type === "number";
const totalsOf = (columns, rows) => columns.map((column) => (summable(column) ? rows.reduce((sum, row) => sum + (Number(row[column.key]) || 0), 0) : null));

// ---------- CSV ----------
const FORMULA_START = /^[=+\-@\t\r]/;
const PLAIN_NUMBER = /^[+-]?[\d\s.,]+$/;
const csvCell = (text) => {
  let value = String(text === null || text === undefined ? "" : text);
  if (FORMULA_START.test(value) && !PLAIN_NUMBER.test(value)) value = `'${value}`;
  return `"${value.replace(/"/g, '""')}"`;
};
const toCsv = ({ columns, rows, currency }) => {
  const lines = [columns.map((column) => csvCell(column.label)).join(",")];
  rows.forEach((row) => lines.push(columns.map((column) => csvCell(textValue(column, row[column.key], currency))).join(",")));
  return Buffer.from(`﻿${lines.join("\r\n")}`, "utf8");
};

// ---------- Excel ----------
const fetchLogo = async (logoUrl) => {
  if (!/^https:\/\//i.test(String(logoUrl || ""))) return null;
  try {
    const response = await axios.get(logoUrl, { responseType: "arraybuffer", timeout: 3000, maxContentLength: 2 * 1024 * 1024 });
    const type = String(response.headers["content-type"] || "");
    const extension = /png/.test(type) ? "png" : /jpe?g/.test(type) ? "jpeg" : null;
    return extension ? { buffer: Buffer.from(response.data), extension } : null;
  } catch {
    return null;
  }
};

const toXlsx = async ({ title, hotel, columns, rows, filtersApplied, exportedAt, exportedBy, currency }) => {
  const workbook = new ExcelJS.Workbook();
  workbook.created = new Date();
  const sheet = workbook.addWorksheet(title.slice(0, 31) || "Export");
  const width = Math.max(columns.length, 1);
  const logo = await fetchLogo(hotel.logoUrl);

  sheet.getCell(1, 1).value = `${hotel.name ? `${hotel.name} · ` : ""}${title}`;
  sheet.getCell(1, 1).font = { bold: true, size: 14 };
  sheet.getCell(2, 1).value = filtersApplied.length ? `Filters: ${filtersApplied.map(([label, value]) => `${label} ${value}`).join(", ")}` : "Filters: none";
  sheet.getCell(3, 1).value = `Exported ${momentText(exportedAt)} (${hotel.timezone}) by ${exportedBy}`;
  [1, 2, 3].forEach((row) => sheet.mergeCells(row, 1, row, width));
  if (logo) {
    const imageId = workbook.addImage({ buffer: logo.buffer, extension: logo.extension });
    sheet.getRow(1).height = 36;
    sheet.addImage(imageId, { tl: { col: Math.max(width - 1, 0), row: 0 }, ext: { width: 120, height: 44 } });
  }

  const headerRow = 5;
  const moneyFormat = currency ? `"${currency.replace(/"/g, "")}" #,##0.##` : "#,##0.##";
  columns.forEach((column, index) => {
    const cell = sheet.getCell(headerRow, index + 1);
    cell.value = column.label;
    cell.font = { bold: true };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF1F5F9" } };
    cell.border = { bottom: { style: "thin" } };
  });
  rows.forEach((row, rowIndex) => {
    columns.forEach((column, index) => {
      const cell = sheet.getCell(headerRow + 1 + rowIndex, index + 1);
      const value = row[column.key];
      cell.value = value === undefined ? null : value;
      if (column.type === "day") cell.numFmt = "dd mmm yyyy";
      if (column.type === "datetime") cell.numFmt = "dd mmm yyyy hh:mm";
      if (column.type === "money") cell.numFmt = moneyFormat;
      if (column.type === "phone") cell.numFmt = "@";
      if (column.type === "status" && STATUS_FILL[value]) cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: STATUS_FILL[value] } };
    });
  });
  const totals = totalsOf(columns, rows);
  if (rows.length && totals.some((total) => total !== null)) {
    const totalRow = headerRow + rows.length + 1;
    sheet.getCell(totalRow, 1).value = "Total";
    totals.forEach((total, index) => {
      if (total === null || index === 0) return;
      const cell = sheet.getCell(totalRow, index + 1);
      cell.value = total;
      if (columns[index].type === "money") cell.numFmt = moneyFormat;
    });
    sheet.getRow(totalRow).font = { bold: true };
  }
  sheet.views = [{ state: "frozen", ySplit: headerRow }];
  sheet.autoFilter = { from: { row: headerRow, column: 1 }, to: { row: headerRow + Math.max(rows.length, 1), column: width } };
  columns.forEach((column, index) => {
    const longest = rows.slice(0, 500).reduce((max, row) => Math.max(max, String(textValue(column, row[column.key], currency)).length), column.label.length);
    sheet.getColumn(index + 1).width = Math.min(Math.max(longest + 2, 10), 60);
  });

  const filtersSheet = workbook.addWorksheet("Filters");
  filtersSheet.addRow(["Filter", "Value"]).font = { bold: true };
  (filtersApplied.length ? filtersApplied : [["(none)", ""]]).forEach((pair) => filtersSheet.addRow(pair));
  filtersSheet.addRow([]);
  filtersSheet.addRow(["Columns", columns.map((column) => column.label).join(", ")]);
  filtersSheet.addRow(["Rows", rows.length]);
  filtersSheet.addRow(["Exported", `${momentText(exportedAt)} (${hotel.timezone})`]);
  filtersSheet.addRow(["Exported by", exportedBy]);
  filtersSheet.getColumn(1).width = 16;
  filtersSheet.getColumn(2).width = 80;

  return Buffer.from(await workbook.xlsx.writeBuffer());
};

// ---------- PDF (print page) ----------
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));
const toPrintHtml = ({ title, hotel, columns, rows, filtersApplied, exportedAt, exportedBy, currency }) => {
  const totals = totalsOf(columns, rows);
  const hasTotals = rows.length && totals.some((total) => total !== null);
  const head = columns.map((column) => `<th>${escapeHtml(column.label)}</th>`).join("");
  const body = rows.map((row) => `<tr>${columns.map((column) => `<td class="${column.type}">${escapeHtml(textValue(column, row[column.key], currency))}</td>`).join("")}</tr>`).join("");
  const foot = hasTotals ? `<tr class="total">${columns.map((column, index) => `<td>${index === 0 ? "Total" : totals[index] === null ? "" : escapeHtml(textValue(column, totals[index], currency))}</td>`).join("")}</tr>` : "";
  const logo = /^https:\/\//i.test(String(hotel.logoUrl || "")) ? `<img src="${escapeHtml(hotel.logoUrl)}" alt="" class="logo">` : "";
  return Buffer.from(`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>${escapeHtml(`${hotel.name ? `${hotel.name} - ` : ""}${title}`)}</title>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Noto+Nastaliq+Urdu&display=swap">
<style>
  body { font-family: Inter, Arial, "Noto Nastaliq Urdu", "Jameel Noori Nastaleeq", "Urdu Typesetting", sans-serif; margin: 24px; color: #111827; }
  header { display: flex; justify-content: space-between; align-items: center; border-bottom: 2px solid #0F4C3F; padding-bottom: 8px; margin-bottom: 12px; }
  h1 { font-size: 18px; margin: 0; } .meta { font-size: 11px; color: #475569; margin: 2px 0; } .logo { max-height: 48px; }
  table { width: 100%; border-collapse: collapse; font-size: 11px; } th, td { border: 1px solid #CBD5E1; padding: 4px 6px; text-align: left; vertical-align: top; }
  th { background: #F1F5F9; } td.money, td.number { text-align: right; white-space: nowrap; } tr.total td { font-weight: 700; background: #F8FAFC; }
  :lang(ur), td { unicode-bidi: plaintext; } @page { size: A4 landscape; margin: 12mm; } @media print { .no-print { display: none; } }
</style></head>
<body onload="setTimeout(function () { window.print(); }, 400)">
<header><div><h1>${escapeHtml(`${hotel.name ? `${hotel.name} · ` : ""}${title}`)}</h1>
<p class="meta">${escapeHtml(filtersApplied.length ? `Filters: ${filtersApplied.map(([label, value]) => `${label} ${value}`).join(", ")}` : "Filters: none")}</p>
<p class="meta">${escapeHtml(`Exported ${momentText(exportedAt)} (${hotel.timezone}) by ${exportedBy} · ${rows.length} rows`)}</p></div>${logo}</header>
<p class="no-print meta">Use the print dialog to save this page as PDF.</p>
<table><thead><tr>${head}</tr></thead><tbody>${body}${foot}</tbody></table>
</body></html>`, "utf8");
};

module.exports = { typedValue, textValue, toCsv, toXlsx, toPrintHtml, csvCell, wallClock };
