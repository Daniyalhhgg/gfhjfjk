// P8.8: one export service for the list pages: Excel, CSV and a print page for PDF.
const test = require("node:test");
const assert = require("node:assert/strict");
const ExcelJS = require("exceljs");
const Booking = require("../models/Booking");
const Setting = require("../models/Setting");
const { createExport, fileNameFor } = require("../services/exports/exportService");
const { DATASETS, pickColumns, pickFilters } = require("../services/exports/datasets");

const admin = (role = "admin") => ({ _id: "a1", role, name: "Sara", restaurantId: "h1" });
const bookings = [
  { customerName: "علی رضا", customerPhone: "923001234567", bookingCategory: "Hi-Tea", bookingDate: new Date("2026-09-05T00:00:00Z"), numberOfPersons: 7, status: "confirmed", paymentStatus: "paid", totalAmount: 15995, advanceAmount: 3199, createdAt: new Date("2026-09-01T21:30:00Z") },
  { customerName: "=HYPERLINK(\"http://x\",\"click\")", customerPhone: "923009998887", bookingCategory: "Dinner", bookingDate: new Date("2026-09-06T00:00:00Z"), numberOfPersons: 2, status: "cancelled", paymentStatus: "unpaid", totalAmount: 5000, advanceAmount: 0, createdAt: new Date("2026-09-02T10:00:00Z") },
];

let lastFilter;
test.beforeEach(() => {
  process.env.DEFAULT_TIMEZONE = "Asia/Karachi";
  Booking.find = (filter) => { lastFilter = filter; return { sort: () => ({ lean: async () => bookings }) }; };
  Setting.findOne = () => ({ select: () => ({ lean: async () => ({ hotel: { name: "Hotel Test", currencySymbol: "Rs", timezone: "Asia/Karachi" } }) }), lean: async () => ({ hotel: { name: "Hotel Test", currencySymbol: "Rs", timezone: "Asia/Karachi" } }) });
});

const readXlsx = async (buffer) => {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);
  return workbook;
};

test("an Excel export has the title, a typed table, a totals row and a Filters sheet", async () => {
  const { file } = await createExport({ admin: admin(), datasetKey: "bookings", format: "xlsx", filters: { from: "2026-09-01", to: "2026-09-30", junk: "x" }, columns: ["customerName", "customerPhone", "bookingDate", "totalAmount", "status", "createdAt"] });
  assert.match(file.fileName, /^Hotel(-Test)?_Bookings_2026-09-01_to_2026-09-30\.xlsx$/);
  const workbook = await readXlsx(file.buffer);
  const sheet = workbook.worksheets[0];
  assert.match(String(sheet.getCell("A1").value), /Bookings/);
  assert.match(String(sheet.getCell("A2").value), /From 2026-09-01, To 2026-09-30/);
  assert.deepEqual([1, 2, 3, 4, 5, 6].map((c) => sheet.getCell(5, c).value), ["Customer", "Phone", "Date", "Status", "Total", "Booked on"], "columns keep the page order");
  assert.equal(sheet.getCell(6, 1).value, "علی رضا", "Urdu text is kept as it is");
  assert.equal(sheet.getCell(6, 2).value, "923001234567", "an admin sees the full number");
  assert.equal(sheet.getCell(6, 3).value.toISOString().slice(0, 10), "2026-09-05", "a booking date stays its day");
  assert.equal(sheet.getCell(6, 5).value, 15995);
  assert.match(sheet.getCell(6, 5).numFmt, /#,##0/);
  assert.equal(sheet.getCell(6, 4).value, "confirmed");
  assert.ok(sheet.getCell(6, 4).fill, "status cells are coloured");
  assert.equal(sheet.getCell(6, 6).value.toISOString().slice(0, 16), "2026-09-02T02:30", "a moment is shown in hotel time");
  assert.equal(sheet.getCell(8, 1).value, "Total");
  assert.equal(sheet.getCell(8, 5).value, 20995);
  assert.equal(sheet.views[0].ySplit, 5, "the header is frozen");
  assert.ok(sheet.autoFilter, "Excel filters are on");
  assert.equal(workbook.getWorksheet("Filters").getCell("A2").value, "From");
  assert.ok(lastFilter.bookingDate.$gte && lastFilter.bookingDate.$lte, "the period filters the query");
});

test("CSV has the UTF-8 marker and a formula name is written as text", async () => {
  const { file } = await createExport({ admin: admin(), datasetKey: "bookings", format: "csv", columns: ["customerName", "totalAmount"] });
  const text = file.buffer.toString("utf8");
  assert.equal(text.charCodeAt(0), 0xfeff);
  assert.match(text, /"علی رضا"/);
  assert.match(text, /"'=HYPERLINK\(""http:\/\/x"",""click""\)"/);
  assert.equal(text.includes('"=HYPERLINK'), false);
});

test("a manager gets masked phone numbers; a role without the permission is refused", async () => {
  const { file } = await createExport({ admin: admin("manager"), datasetKey: "bookings", format: "csv", columns: ["customerPhone"] });
  const text = file.buffer.toString("utf8");
  assert.match(text, /"\*{8}4567"/);
  assert.equal(text.includes("923001234567"), false);
  await assert.rejects(createExport({ admin: admin("viewer"), datasetKey: "bookings", format: "csv" }), (error) => error.code === "AUTH_FORBIDDEN");
  await assert.rejects(createExport({ admin: admin(), datasetKey: "nothing", format: "csv" }), (error) => error.code === "VALIDATION_FAILED");
  await assert.rejects(createExport({ admin: admin(), datasetKey: "bookings", format: "docx" }), (error) => error.code === "VALIDATION_FAILED");
});

test("the PDF page is escaped, branded and prints itself", async () => {
  const { file } = await createExport({ admin: admin(), datasetKey: "bookings", format: "pdf" });
  const html = file.buffer.toString("utf8");
  assert.match(file.contentType, /text\/html/);
  assert.match(html, /Noto Nastaliq Urdu/);
  assert.match(html, /window\.print\(\)/);
  assert.match(html, /علی رضا/);
  assert.equal(html.includes('=HYPERLINK("http'), false, "cell text is HTML-escaped");
});

test("a large export runs in the background and says so", async () => {
  process.env.EXPORT_BACKGROUND_ROWS = "1";
  const created = [];
  const ExportJob = { create: async (data) => { created.push(data); return { _id: "job1", status: "running", rowCount: data.rowCount }; }, updateOne: async () => {} };
  try {
    const result = await createExport({ admin: admin(), datasetKey: "bookings", format: "xlsx", models: { ExportJob } });
    assert.deepEqual(result.job, { id: "job1", status: "running", rowCount: 2 });
    assert.ok(created[0].expiresAt > new Date(), "the file is kept for a limited time");
  } finally {
    delete process.env.EXPORT_BACKGROUND_ROWS;
  }
});

test("columns and filters are limited to what the page has", () => {
  assert.deepEqual(pickColumns(DATASETS.bookings, ["status", "nope"]).map((c) => c.key), ["status"]);
  assert.equal(pickColumns(DATASETS.bookings, []).length, DATASETS.bookings.columns.length);
  assert.deepEqual(pickFilters(DATASETS.revenue, { from: "2026-01-01", status: "x" }), { from: "2026-01-01" });
  assert.equal(fileNameFor({ hotelName: "Hotel d'GATES", dataset: { label: "Revenue history" }, filters: {}, extension: "csv", today: "2026-12-11" }), "Hotel-d-GATES_Revenue-history_start_to_2026-12-11.csv");
});

// One-booking documents (confirmation, quotation, receipt) as print pages for PDF.
test("a booking document shows a confirmation, a quotation or a receipt from the booking's state", async () => {
  const WeddingBooking = require("../models/WeddingBooking");
  const { bookingDocument } = require("../services/exports/documents");
  Booking.findOne = () => ({ lean: async () => ({ _id: "64f1a2b3c4d5e6f7a8b9c0d1", customerName: "علی", customerPhone: "923001234567", bookingCategory: "Hi-Tea", bookingDate: new Date("2026-09-05T00:00:00Z"), numberOfPersons: 7, status: "confirmed", paymentStatus: "paid", totalAmount: 15995, advanceAmount: 3199, advancePercent: 20, paymentVerifiedAt: new Date("2026-09-01T10:00:00Z") }) });
  const confirmation = (await bookingDocument({ admin: admin("manager"), kind: "booking", id: "x" })).buffer.toString("utf8");
  assert.match(confirmation, /Booking confirmation/);
  assert.match(confirmation, /Receipt/);
  assert.match(confirmation, /15,995/);
  assert.match(confirmation, /\*{8}4567/, "a manager sees a masked number");
  assert.match(confirmation, /علی/);

  WeddingBooking.findOne = () => ({ lean: async () => ({ _id: "64f1a2b3c4d5e6f7a8b9c0d2", bookingType: "wedding", customerName: "<b>Ali</b>", customerPhone: "923001234567", stage: "proposal", hallName: "Grand", answers: { weddingDate: "2026-10-01" }, quotation: { guests: 300, menuPricePerPerson: 2500, menuSubtotal: 750000, hallRental: 100000, taxPercent: 16, taxAmount: 136000, total: 986000, advanceRequired: 197200, advancePercent: 20 } }) });
  const quotation = (await bookingDocument({ admin: admin(), kind: "event", id: "y" })).buffer.toString("utf8");
  assert.match(quotation, /Wedding quotation/);
  assert.match(quotation, /986,000/);
  assert.match(quotation, /923001234567/, "an admin sees the full number");
  assert.equal(quotation.includes("<b>Ali</b>"), false, "names are escaped");

  await assert.rejects(bookingDocument({ admin: admin("viewer"), kind: "booking", id: "x" }), (error) => error.code === "AUTH_FORBIDDEN");
  await assert.rejects(bookingDocument({ admin: admin(), kind: "invoice", id: "x" }), (error) => error.code === "VALIDATION_FAILED");
});
