// utils/invoiceHelper.js

const axios = require("axios");
const { formatLocalDate } = require("./timeChange");
require('dotenv').config();
const path = require("path");
const fs = require("fs");
const PDFDocument = require("pdfkit");
const efs = require("fs-extra");
const puppeteer = require("puppeteer");
const { withPage } = require("./pdfBrowser");
const db = require("../db");
const moment = require("moment")

async function imageUrlToBase64(url) {
  const response = await axios.get(url, {
    responseType: "arraybuffer",
  });
  const mimeType = response.headers["content-type"];
  const base64 = Buffer.from(response.data).toString("base64");
  return `data:${mimeType};base64,${base64}`;
}

function formatRupeesPaise(value) {
  return (Number(value || 0) / 100).toFixed(2);
}

// async function generateBillPDF(bill) {
//   const tempDir = path.join(__dirname, "../temp");
//   await efs.ensureDir(tempDir);

//   const filePath = path.join(tempDir, `bill-${bill.bill_id}.pdf`);

//   const projectLogoPath = path.join(__dirname, "../images/aditilogo.jpg");
//   let projectLogoBase64 = "";
//   try {
//     const logoBuffer = fs.readFileSync(projectLogoPath);
//     projectLogoBase64 = logoBuffer.toString("base64");
//   } catch (err) {
//     console.error("  Project logo not found:", err.message);
//   }

//   const clinicLogo = bill.clinic_logo
//     ? `${process.env.IMAGE_BASE_URL}${bill.clinic_logo}`
//     : "";
//    let clinicLogoHTML = "";
// if (bill.clinic_logo) {
//   const imageUrl = `${process.env.IMAGE_BASE_URL}${bill.clinic_logo}`;
//   if (await validateImage(imageUrl)) {
//     clinicLogoHTML = `<img src="${imageUrl}" alt="Clinic Logo" />`;
//   }
// }
//   const htmlContent = `
//   <html>
//   <head>
//     <style>
//       body { font-family: Arial, sans-serif; color: #222; margin: 10mm; }
//       .header-table { width: 100%; border-collapse: collapse; border-bottom: 2px solid #ddd; padding-bottom: 20px; margin-bottom: 10px; }
//       .header-left, .header-right { width: 100px; vertical-align: top; padding: 0 10px 0 0; }
//       .header-left img, .header-right img { width: 100px; height: auto; }
//       .clinic-info { vertical-align: top; padding: 0 10px 0px 80px; max-width: 250px; }
//       .clinic-info h1 { margin: 0; font-size: 20px; color: #1a1a1a; font-weight: bold; }
//       .clinic-info p { margin: 2px 0 0 0; font-size: 12px; color: #555; line-height: 1.2; }
//       table { width: 100%; border-collapse: collapse; margin-top: 15px; }
//       th, td { text-align: left; padding: 8px; border-bottom: 1px solid #ddd; }
//       th { background-color: #f2f2f2; }
//       .summary { margin-top: 25px; font-size: 14px; line-height: 1.6; }
//       .footer { text-align: center; font-size: 12px; color: #777; margin-top: 40px; border-top: 1px solid #ddd; padding-top: 10px; }
//     </style>
//   </head>
//   <body>
//     <table class="header-table">
//       <tr>
//         <td class="header-left">${projectLogoBase64 ? `<img src="data:image/jpeg;base64,${projectLogoBase64}" alt="Project Logo" />` : ''}</td>
//         <td class="clinic-info">
//           <h1>${bill.clinic_name}</h1>
//           <p>${bill.clinic_address || ''}</p>
//           <p>${bill.clinic_phone_country_code}${bill.clinic_phone_number}, ${bill.clinic_email}</p>
//         </td>
//           <td class="header-right">
//   ${clinicLogoHTML}
// </td>

//       </tr>
//     </table>
//     <h2>Bill Details</h2>
//     <p><strong>Bill ID:</strong> ${bill.bill_id}</p>
//     <p><strong>Date:</strong> ${bill.created_at}</p>
//     <p><strong>Doctor:</strong> ${bill.doctor_name}</p>
//     <p><strong>Patient:</strong> ${bill.patient_name}</p>
//     <h3>Bill Items</h3>
//     <table>
//       <thead><tr><th>Item Name</th><th>Amount (₹)</th></tr></thead>
//       <tbody>${bill.items.map(item => `<tr><td>${item.treatment_name || item.medication_name || "Unnamed"}</td><td>${Number(item.amount).toFixed(2)}</td></tr>`).join('')}</tbody>
//     </table>
//     <div class="summary">
//       <h3>Summary</h3>
//       <p><strong>Total Amount:</strong> ₹${Number(bill.total_amount).toFixed(2)}</p>
//       <p><strong>Paid Amount:</strong> ₹${Number(bill.paid_amount).toFixed(2)}</p>
//       <p><strong>Due Amount:</strong> ₹${(Number(bill.total_amount) - Number(bill.paid_amount)).toFixed(2)}</p>
//       <p><strong>Status:</strong> ${bill.status.toUpperCase()}</p>
//     </div>
//     <div class="footer">
//       <p>Thank you for choosing ATIDI NRI CARE</p>
//       <p>This is a computer-generated document. No signature required.</p>
//     </div>
//   </body>
//   </html>
//   `;

// const browser = await puppeteer.launch({
//   headless: true,
//   args: [
//     "--no-sandbox",
//     "--disable-setuid-sandbox",
//     "--disable-dev-shm-usage",
//     "--disable-accelerated-2d-canvas",
//     "--disable-gpu",
//   ],
// });

//   const page = await browser.newPage();
//   try{
//   await page.setContent(htmlContent, { waitUntil: "networkidle0" });
//   await page.pdf({
//     path: filePath,
//     format: "A4",
//     printBackground: true,
//     margin: { top: "10mm", bottom: "10mm", left: "10mm", right: "10mm" },
//   });
// } catch (err) {
//   console.error("PDF error:", err);
// } finally {
//   await browser.close();
// }

//   return filePath;
// }

async function generateBillPDF(bill) {
  const tempDir = path.join(__dirname, "../temp");
  await efs.ensureDir(tempDir);

  const filePath = path.join(tempDir, `bill-${bill.bill_id}.pdf`);

  const projectLogoPath = path.join(__dirname, "../images/aditilogo.jpg");
  let projectLogoBase64 = "";
  try {
    const logoBuffer = fs.readFileSync(projectLogoPath);
    projectLogoBase64 = logoBuffer.toString("base64");
  } catch (err) {
    console.error("  Project logo not found:", err.message);
  }

  const clinicLogo = bill.clinic_logo
    ? `${process.env.IMAGE_BASE_URL}${bill.clinic_logo}`
    : "";
  const headerHTML = await generatePDFHeader({
    projectLogoBase64,
    clinicLogo: bill.clinic_logo ? `${process.env.IMAGE_BASE_URL}${bill.clinic_logo}` : "",
    clinic_name: bill.clinic_name,
    clinic_address: bill.clinic_address,
    clinic_phone_country_code: bill.clinic_phone_country_code,
    clinic_phone_number: bill.clinic_phone_number,
    clinic_email: bill.clinic_email,
  });

  const htmlContent = `
  <html>
  <head>
    <style>
      body { font-family: Arial, sans-serif; color: #222; margin: 10mm; }
      table { width: 100%; border-collapse: collapse; margin-top: 15px; }
      th, td { text-align: left; padding: 8px; border-bottom: 1px solid #ddd; }
      th { background-color: #f2f2f2; }
      .summary { margin-top: 25px; font-size: 14px; line-height: 1.6; }
      .footer { text-align: center; font-size: 12px; color: #777; margin-top: 40px; border-top: 1px solid #ddd; padding-top: 10px; }
    </style>
  </head>
  <body>
     ${headerHTML}
    <h2>Bill Details</h2>
    <p><strong>Bill ID:</strong> ${bill.bill_id}</p>
    <p><strong>Date:</strong> ${new Date(bill.created_at).toLocaleDateString()}</p>
    <p><strong>Doctor:</strong> ${bill.doctor_name}</p>
    <p><strong>Patient Name:</strong> ${bill.patient_name}</p>
    <h3>Bill Items</h3>
    <table>
      <thead><tr><th>Item Name</th><th>Amount (₹)</th></tr></thead>
      <tbody>${bill.items.map(item => `<tr><td>${item.treatment_name || item.medication_name || "Unnamed"}</td><td>${Number(item.amount).toFixed(2)}</td></tr>`).join('')}</tbody>
    </table>
    <div class="summary">
      <h3>Summary</h3>
      <p><strong>Total Amount:</strong> ₹${Number(bill.total_amount).toFixed(2)}</p>
      <p><strong>Paid Amount:</strong> ₹${Number(bill.paid_amount).toFixed(2)}</p>
      <p><strong>Due Amount:</strong> ₹${(Number(bill.total_amount) - Number(bill.paid_amount)).toFixed(2)}</p>
      <p><strong>Status:</strong> ${bill.status.toUpperCase() === "PARTIAL" ? "PARTIALLY PAID" : bill.status.toUpperCase()}</p>
    </div>
    <div class="footer">
      <p>Thank you for choosing ATIDI NRI CARE</p>
      <p>This is a computer-generated document. No signature required.</p>
    </div>
  </body>
  </html>
  `;

  // --- Generate PDF using Puppeteer ---
  // const browser = await puppeteer.launch({
  //   headless: true,
  //   args: [
  //     "--no-sandbox",
  //     "--disable-setuid-sandbox",
  //     "--disable-dev-shm-usage",
  //     "--disable-accelerated-2d-canvas",
  //     "--disable-gpu",
  //   ],
  // });

  //   const page = await browser.newPage();
  //   try{
  //   await page.setContent(htmlContent, { waitUntil: "networkidle0" });
  //   await page.pdf({
  //     path: filePath,
  //     format: "A4",
  //     printBackground: true,
  //     margin: { top: "10mm", bottom: "10mm", left: "10mm", right: "10mm" },
  //   });
  // } catch (err) {
  //   console.error("PDF error:", err);
  // } finally {
  //   await browser.close();
  // }
  await withPage(async (page) => {
    await page.setContent(htmlContent, {
      waitUntil: "domcontentloaded",
      timeout: 0
    });
    await page.pdf({
      path: filePath,
      format: "A4",
      printBackground: true,
      margin: { top: "10mm", bottom: "10mm", left: "10mm", right: "10mm" },
    });
  });
  return filePath;
}



async function fetchImageBuffer(url) {
  try {
    const resp = await axios.get(url, { responseType: "arraybuffer" });
    return Buffer.from(resp.data, "binary");
  } catch (err) {
    console.warn("  Image fetch failed:", err.message);
    return null;
  }
}
async function generateInvoiceId(payment) {
  const [rows] = await db.query(
    "SELECT `prefix`, `suffix` FROM `prefix` WHERE branch_id = ? AND `type` = 'invoice'", [payment.clinic_id]
  );
  const getstr = rows[0];
  const d = new Date(payment.created_at);
  const pad = (n) => String(n).padStart(2, "0");

  const timestamp =
    d.getFullYear() +
    pad(d.getMonth() + 1) +
    pad(d.getDate()) +
    pad(d.getHours()) +
    pad(d.getMinutes()) +
    pad(d.getSeconds());
  return `${getstr?.prefix ? getstr.prefix + getstr.suffix : "INVOICE"}-${payment.id}${timestamp}`;
}


// async function generatePDFHeader({
//   projectLogoBase64 = "",
//   clinicLogo = "",
//   clinic_name = "",
//   clinic_address = "",
//   clinic_phone_country_code = "",
//   clinic_phone_number = "",
//   clinic_email = "",

// }) 
// {
//   let clinicLogoImg = "";
// if (clinicLogo) {
//   const imageUrl =clinicLogo;
//   // console.log("imageUrl",imageUrl);
//   const res = await validateImage(imageUrl);
//   // console.log("response",res);
//   if (res) {
//     clinicLogoImg = `<img src="${imageUrl}" alt="Clinic Logo" />`;
//   }
// }
// // console.log("clinicLogo",clinicLogo);
// // console.log(clinicLogoImg);
//   return `
//     <style>
//       .header {
//         display: flex;
//         justify-content: space-between;
//         align-items: flex-start;
//         border-bottom: 2px solid #ddd;
//         padding-bottom: 5px;
//         margin-bottom: 10px;
//       }
//       .header-left img {
//         width: 100px;
//         height: 100px;
//         object-fit: contain;
//       }
//       .header-right {
//         display: flex;
//         flex-direction: column;
//         align-items: flex-end;
//         gap: 2px;
//       }
//       .header-right img {
//         width: 100px;
//         height: 100px;
//         object-fit: contain;
//       }
//       .clinic-info {
//         display: flex;
//         flex-direction: column;
//         align-items: flex-start;
//         justify-content: left;
//         text-align: left;
//         margin-right: 10px;
//         max-width: 250px;
//       }
//       .clinic-info h1 {
//         margin: 0;
//         font-size: 20px;
//         color: #1a1a1a;
//         font-weight: bold;
//         text-align: left;
//       }
//       .clinic-info p {
//         margin: 2px 0 0 0;
//         font-size: 12px;
//         color: #555;
//         line-height: 1.2;
//         text-align: left;
//       }
//     </style>

//     <div class="header">
//       <div class="header-left">
//         ${
//           projectLogoBase64
//             ? `<img src="data:image/jpeg;base64,${projectLogoBase64}" alt="Project Logo" />`
//             : ""
//         }
//       </div>

//       <div style="display: flex; align-items: flex-end; gap: 5px;">
//         <div class="clinic-info">
//           <h1>${clinic_name}</h1>
//           <p>${clinic_address || ""}</p>
//           <p>${clinic_phone_country_code}${clinic_phone_number}, ${clinic_email}</p>
//         </div>

//         <div class="header-right">
//           ${clinicLogoImg}
//         </div>
//       </div>
//     </div>
//   `;
// }
async function generatePDFHeader({
  projectLogoBase64 = "",
  clinicLogo = "",
  clinic_name = "",
  clinic_address = "",
  clinic_phone_country_code = "",
  clinic_phone_number = "",
  clinic_email = "",
}) {
  let clinicLogoImg = "";
  if (clinicLogo) {
    const imageUrl = clinicLogo;
    const res = await validateImage(imageUrl);
    if (res) {
      const base64Logo = await imageUrlToBase64(clinicLogo);
      // clinicLogoImg = `<img src="${imageUrl}" alt="Clinic Logo" />`;
      clinicLogoImg = `<img src="${base64Logo}" alt="Clinic Logo" />`;
    }
  }
  return `
    <style>
      .header {
        display: flex;
        justify-content: space-between;
        align-items: stretch; /* Ensure children are equal height */
        border-bottom: 2px solid #ddd;
        padding-bottom: 5px;
        margin-bottom: 10px;
      }
      .header-left {
        display: flex;
        align-items: center; /* Center the logo vertically */
        height: 100px; /* Fixed height for consistency */
      }
      .header-left img {
        width: 100px;
        height: 100px;
        object-fit: contain;
      }
      .header-right {
        display: flex;
        align-items: center; /* Center content vertically */
        height: 100px; /* Fixed height for consistency */
      }
      .header-right img {
        width: 100px;
        height: 100px;
        object-fit: contain;
      }
      .clinic-info {
        display: flex;
        flex-direction: column;
        justify-content: center; /* Center content vertically */
        text-align: left;
        margin-right: 10px;
        max-width: 250px;
        height: 100px; /* Fixed height for consistency */
      }
      .clinic-info h1 {
        margin: 0;
        font-size: 14px;
        color: #1a1a1a;
        font-weight: bold;
        text-align: left;
      }
      .clinic-info p {
        margin: 2px 0 0 0;
        font-size: 9px;
        color: #555;
        line-height: 1.2;
        text-align: left;
      }
    </style>

    <div class="header">
      <div class="header-left">
        ${projectLogoBase64
      ? `<img src="data:image/jpeg;base64,${projectLogoBase64}" alt="Project Logo" />`
      : ""
    }
      </div>

      <div class="header-right">
        <div class="clinic-info">
          <h1>${clinic_name}</h1>
          <p>${clinic_address || ""}</p>
          <p>${clinic_phone_country_code}${clinic_phone_number}, ${clinic_email}</p>
        </div>
        ${clinicLogoImg}
      </div>
    </div>
  `;
}
async function generateInvoicePDF({ bill, payment, preview = false, res = null, emailTo = null }) {
  const tempDir = path.join(__dirname, "../temp");
  if (!fs.existsSync(tempDir)) fs.mkdirSync(tempDir, { recursive: true });

  // const fileName = `invoice-${bill.bill_id}.pdf`;
  const invoiceId = payment.invoice_id ? payment.invoice_id : await generateInvoiceId(payment);
  const fileName = invoiceId ? invoiceId + ".pdf" : `invoice-${bill.bill_id}.pdf`;
  const filePath = path.join(tempDir, fileName);

  // Project Logo
  const projectLogoPath = path.join(__dirname, "../images/aditilogo.jpg");
  let projectLogoBase64 = "";
  try {
    const logoBuffer = fs.readFileSync(projectLogoPath);
    projectLogoBase64 = logoBuffer.toString("base64");
  } catch (err) {
    console.error("  Project logo missing:", err.message);
  }

  // Clinic Logo
  const clinicLogo = bill.letter_head ? `${process.env.IMAGE_BASE_URL}${bill.letter_head}` : "";

  // Header HTML
  const headerHTML = await generatePDFHeader({
    projectLogoBase64,
    clinicLogo,
    clinic_name: bill.clinic_name,
    clinic_address: bill.clinic_location || "",
    clinic_phone_country_code: bill.clinic_phone_country_code || "+91",
    clinic_phone_number: bill.clinic_mobile_number || "",
    clinic_email: bill.clinic_email || "",
  });
  //  const invoiceId = generateInvoiceId(payment);

  // Full HTML
  const htmlContent = `
  <html>
    <head>
      <style>
        body { font-family: Arial, sans-serif; color: #222; margin: 10mm; }
        h2, h3 { color: #333; }
        table { width: 100%; border-collapse: collapse; margin-top: 15px; }
        th, td { padding: 8px; border-bottom: 1px solid #ddd; text-align: left; }
        th { background-color: #f2f2f2; }
        .summary { margin-top: 25px; font-size: 14px; line-height: 1.6; }
        .footer { text-align: center; font-size: 12px; color: #777; margin-top: 40px; border-top: 1px solid #ddd; padding-top: 10px; }
      </style>
    </head>
    <body>
      ${headerHTML}

      <h2>Invoice Details</h2>
      <p><strong>Invoice ID:</strong> ${invoiceId}</p>
      <p><strong>Date:</strong> ${new Date(bill.created_at).toLocaleDateString()}</p>
      <p><strong>Patient Name:</strong> ${bill.full_name}</p>
      <p><strong>Email:</strong> ${bill.email}</p>

      <h3>Payment Summary</h3>
      <table>
        <tr><th>Payment ID</th><td>${payment.payment_id}</td></tr>
        <tr><th>Mode</th><td>${payment.payment_group || "N/A"}</td></tr>
        <tr><th>Amount</th><td>₹${Number(payment.amount).toFixed(2)}</td></tr>
        <tr><th>Status</th><td>${payment.status || "Completed"}</td></tr>
      </table>

      <div class="summary">
        <h3>Bill Summary</h3>
        <p><strong>Total Amount:</strong> ₹${Number(bill.total_amount).toFixed(2)}</p>
        <p><strong>Paid:</strong> ₹${Number(bill.paid_amount).toFixed(2)}</p>
        <p><strong>Due:</strong> ₹${(bill.total_amount - bill.paid_amount).toFixed(2)}</p>
        <p><strong>Status:</strong> ${bill.status ? bill.status.toUpperCase().replace("_", " ") : "N/A"}</p>
      </div>

      <div class="footer">
        <p>Thank you for choosing <strong>${bill.clinic_name}</strong></p>
        <p>This is a computer-generated document. No signature required.</p>
      </div>
    </body>
  </html>
  `;

  // Launch Puppeteer
  //   const browser = await puppeteer.launch({
  //     headless: true,
  //     args: [
  //       "--no-sandbox",
  //       "--disable-setuid-sandbox",
  //       "--disable-dev-shm-usage",
  //       "--disable-accelerated-2d-canvas",
  //       "--disable-gpu",
  //     ],
  //   });

  //   const page = await browser.newPage();
  //   try{
  //   await page.setContent(htmlContent, { waitUntil: "networkidle0" });

  //   const pdfBuffer = await page.pdf({
  //     path: preview ? undefined : filePath,
  //     format: "A4",
  //     printBackground: true,
  //     margin: { top: "15mm", bottom: "15mm", left: "15mm", right: "15mm" },
  //   });

  //   } catch (err) {
  //   console.error("PDF error:", err);
  // } finally {
  //   await browser.close();
  // }
  await withPage(async (page) => {
    await page.setContent(htmlContent, {
      waitUntil: "domcontentloaded",
      timeout: 0
    });
    await page.pdf({
      path: preview ? undefined : filePath,
      format: "A4",
      printBackground: true,
      margin: { top: "15mm", bottom: "15mm", left: "15mm", right: "15mm" },
    });
  });
  console.log(filePath)
  return [filePath, invoiceId];
}

async function generateDoctorAppointmentsPDF({
  appointments,
  clinicDetails,
  isAdmin
}) {
  console.log(isAdmin)
  const tempDir = path.join(__dirname, "../temp");
  if (!fs.existsSync(tempDir)) fs.mkdirSync(tempDir, { recursive: true });

  const fileName = `doctor-appointments-${Date.now()}.pdf`;
  const filePath = path.join(tempDir, fileName);
  const projectLogoPath = path.join(__dirname, "../images/aditilogo.jpg");
  let projectLogoBase64 = "";
  try {
    const logoBuffer = fs.readFileSync(projectLogoPath);
    projectLogoBase64 = logoBuffer.toString("base64");
  } catch (err) {
    console.error("  Project logo missing:", err.message);
  }
  // Header HTML
  const headerHTML = await generatePDFHeader({
    projectLogoBase64,
    clinicLogo: clinicDetails.letter_head
      ? `${process.env.IMAGE_BASE_URL}${clinicDetails.letter_head}`
      : "",
    clinic_name: clinicDetails.clinic_name,
    clinic_address: clinicDetails.clinic_location || "",
    clinic_phone_country_code: clinicDetails.phone_country_code || "+91",
    clinic_phone_number: clinicDetails.phone_number || "",
    clinic_email: clinicDetails.email || "",
  });

  // Table HTML
  const tableRows = appointments
    .map((appt, i) => {
      const details = appt.appointmentDetails;
      const user = appt.user?.[0];
      const doctor = appt.doctor?.[0];

      let checked_in_status;
      switch (details.checked_in_status) {
        case 0:
          checked_in_status = "scheduled";
          break;
        case 1:
          checked_in_status = "checked_in";
          break;
        case 2:
          checked_in_status = "engaged";
          break;
        case 4:
          checked_in_status = "completed";
          break;
        case 5:
          checked_in_status = "cancelled";
          break;
        case 6:
          checked_in_status = "completed";
          break;
        case 7:
          checked_in_status = "no show";
          break;
        case 7:
          checked_in_status = "waiting";
          break;
        case 7:
          checked_in_status = "others";
          break;
        default:
          break;
      }
      return `
        <tr>
          <td>${i + 1}</td>
          <td>${details.appointment_id}</td>
          <td>${user?.full_name || ""}</td>
          ${isAdmin ?
          `<td>${user ? user.phone_number ? user.phone_country_code + user.phone_number : "" : ""}</td>` : ``}
          <td>${details.appointment_date}</td>
          <td>${details.appointment_time_slot}</td>
          <td>${checked_in_status}</td>
          <td>${doctor?.full_name || ""}</td>
        </tr>`;
    })
    .join("");

  const htmlContent = `
  <html>
    <head>
      <style>
        body { font-family: Arial, sans-serif; margin: 10mm; color: #222; }
        h2 { text-align: center; color: #333; }
        table { width: 100%; border-collapse: collapse; margin-top: 15px; }
        th, td { border: 1px solid #ddd; padding: 8px; font-size: 10px; text-align: left; }
        th { background-color: #f2f2f2; }
        .footer {
          text-align: center;
          font-size: 12px;
          color: #777;
          margin-top: 30px;
          border-top: 1px solid #ddd;
          padding-top: 10px;
        }
      </style>
    </head>
    <body>
      ${headerHTML}
      <h2>Doctor Appointment Report</h2>
      <table>
        <thead>
          <tr>
            <th>S.No</th>
            <th>Appointment ID</th>
            <th>Patient Name</th>
            ${isAdmin ?
      `<th>Patient Phone</th>` : ``
    }
            <th>Appointment Date</th>
            <th>Appointment Time</th>
            <th>Appointment Status</th>
            <th>Doctor Name</th>
          </tr>
        </thead>
        <tbody>${tableRows}</tbody>
      </table>

      <div class="footer">
        <p>Generated on ${new Date().toLocaleString()}</p>
      </div>
    </body>
  </html>`;

  const browser = await puppeteer.launch({
    headless: true,
    args: ["--no-sandbox", "--disable-setuid-sandbox"],
    // executablePath: process.env.PUPPETEER_EXECUTABLE_PATH || null, // for local use system chrome
  });

  const page = await browser.newPage();
  try {
    await page.setContent(htmlContent, { waitUntil: "networkidle0" });

    await page.pdf({
      path: filePath,
      format: "A4",
      printBackground: true,
      margin: { top: "15mm", bottom: "15mm", left: "10mm", right: "10mm" },
    });

  } catch (err) {
    console.error("PDF error:", err);
  } finally {
    await browser.close();
  }
  return filePath;
}


async function generateBillsPDF(data) {
  const tempDir = path.join(process.cwd(), "temp");
  if (!fs.existsSync(tempDir)) fs.mkdirSync(tempDir, { recursive: true });

  const fileName = `bills-report-${Date.now()}.pdf`;
  const pdfPath = path.join(tempDir, fileName);
  // console.log("pdfPath",pdfPath);
  const {
    bills = [],
    total_billing_amount,
    total_payments_received,
    total_pending_amount,
    pending_bills_count,
  } = data || {};


  // console.log("total_billing_amount",total_billing_amount);

  //   Header section (reused predefined function)
  // const headerHTML = await generatePDFHeader({
  // title: "Bills Report",
  // subtitle: "Consolidated billing summary",
  // ...headerData,
  //});

  //   Bills + items HTML
  const billsHTML = bills
    .map((bill, i) => {
      const itemsHTML = bill.items
        ?.map(
          (item, idx) => `
          <tr>
            <td style="text-align:center;">${idx + 1}</td>
            <td>${bill.item_type == "treatment" ? item.treatment_name : item.medication_name}</td>
            <td>₹${item.amount}</td>
            ${bill.item_type == "treatment" ? `<td>${item.treatment_status || "-"}</td>` : ""} 
            
          </tr>`
        )
        .join("") || "";

      return `
        <div style="border:1px solid #ddd; border-radius:8px; margin-bottom:25px; padding:12px;">
          <h3 style="margin-bottom:8px; color:#333;">Bill #${i + 1}: ${bill.bill_id}</h3>
          <table style="width:100%;border-collapse:collapse;font-size:12px;margin-bottom:8px;">
            <tr><th align="left">Appointment ID</th><td>${bill.appointment_id || "-"}</td></tr>
            <tr><th align="left">Patient Name</th><td>${bill.patient_name || "-"}</td></tr>
            <tr><th align="left">Doctor</th><td>${bill.doctor_name || "-"}</td></tr>
            <tr><th align="left">Clinic Name</th><td>${bill.clinic_name || "-"}</td></tr>
            <tr><th align="left">Bill Date</th><td>${formatLocalDate(bill.created_at) || "-"}</td></tr>
            <tr><th align="left">Status</th><td>${bill.status || "-"}</td></tr>
            <tr><th align="left">Total Amount</th><td>₹${bill.amount}</td></tr>
            
             ${bill.discount > 0
          ? `<tr><th align="left">Discount</th><td>${bill.discount_type == "percentage" ? bill.discount + "%" : "₹" + bill.discount}</td></tr><tr><th align="left">Amount after Discount</th><td>₹${bill.total_amount}</td></tr>`
          : ""
        }
              <tr><th align="left">Paid</th><td>₹${bill.paid_amount}</td></tr>
            <tr><th align="left">Due</th><td>₹${bill.due_amount}</td></tr>
          </table>

          ${itemsHTML
          ? `
              <h4 style="margin-top:10px;color:#444;">Items</h4>
              <table style="width:100%;border-collapse:collapse;font-size:12px;">
                <thead>
                  <tr>
                    <th style="background:#f2f2f2;text-align:center">S.No</th>
                    <th style="background:#f2f2f2;">${bill.item_type == "treatment" ? "Treatment Name" : "Medication Name"}</th>
                    <th style="background:#f2f2f2;">Amount</th>
                    ${bill.item_type == "treatment" ? `<th style="background:#f2f2f2;">Status</th>` : ""}
                    
                  </tr>
                </thead>
                <tbody>${itemsHTML}</tbody>
              </table>
              `
          : ""
        }
        </div>`;
    })
    .join("");

  //   Summary footer
  const summaryHTML = `
    <div style="margin-top:30px;border-top:2px solid #ccc;padding-top:10px;">
      <h3 style="margin-bottom:8px;">Summary</h3>
      <table style="width:100%;border-collapse:collapse;font-size:13px;">
        <tr><th>Total Billing Amount</th><td>₹${total_billing_amount}</td></tr>
        <tr><th>Total Payments Received</th><td>₹${total_payments_received}</td></tr>
        <tr><th>Total Pending Amount</th><td>₹${total_pending_amount}</td></tr>
        <tr><th>Pending Bills Count</th><td>${pending_bills_count}</td></tr>
      </table>
    </div>`;

  //   Combine everything
  const html = `
  <html>
    <head>
      <meta charset="UTF-8" />
      <style>
        body { font-family: Arial, sans-serif; margin: 15mm; color: #222; }
        h1, h2, h3, h4 { color: #333; margin-bottom: 6px; }
        table { border-collapse: collapse; width: 100%; margin-bottom: 10px; }
        th, td { border: 1px solid #ccc; padding: 6px; font-size: 12px; }
        th { background-color: #f9f9f9; text-align: left; }
      </style>
    </head>
    <body>
    
      ${billsHTML}
      ${summaryHTML}
    </body>
  </html>`;

  //   Generate PDF
  //   const browser = await puppeteer.launch({
  //     headless: true,
  //     args: ["--no-sandbox", "--disable-setuid-sandbox"],
  //     //  executablePath: process.env.PUPPETEER_EXECUTABLE_PATH || null,

  //   });
  //   const page = await browser.newPage();
  //   try{
  //   await page.setContent(html, { waitUntil: "networkidle0" });
  //   await page.pdf({
  //     path: pdfPath,
  //     format: "A4",
  //     printBackground: true,
  //     margin: { top: "15mm", bottom: "15mm" },
  //   });
  //   } catch (err) {
  //   console.error("PDF error:", err);
  // } finally {
  //   await browser.close();
  // }
  await withPage(async (page) => {
    await page.setContent(html, {
      waitUntil: "domcontentloaded",
      timeout: 0
    });
    await page.pdf({
      path: pdfPath,
      format: "A4",
      printBackground: true,
      margin: { top: "15mm", bottom: "15mm" },
    });
  });

  return pdfPath;
}

async function generateMedicationReportHTML({ medications, appointment, clinicDetails }) {
  // --- Load project logo if needed ---
  let projectLogoBase64 = "";
  const projectLogoPath = path.join(__dirname, "../images/aditilogo.jpg");
  if (fs.existsSync(projectLogoPath)) projectLogoBase64 = fs.readFileSync(projectLogoPath).toString("base64");

  const headerHTML = await generatePDFHeader({
    projectLogoBase64,
    clinicLogo: process.env.IMAGE_BASE_URL + clinicDetails.letter_head || "",
    clinic_name: clinicDetails.clinic_name,
    clinic_address: clinicDetails.clinic_location + "," + clinicDetails.zip_code + "," + clinicDetails.city + "," + clinicDetails.state,
    clinic_phone_country_code: clinicDetails.phone_country_code || "+91",
    clinic_phone_number: clinicDetails.phone_number || "",
    clinic_email: clinicDetails.email || "",
  });

  const rowsHTML = medications
    .map((med, idx) => {
      let timing = "";
      try {
        timing = JSON.parse(med.dosage_intake_timing)?.join(", ") || "";
      } catch {
        timing = med.dosage_intake_timing || "";
      }
      return `
        <tr>
          <td>${idx + 1}</td>
          <td class="text-left">${med.treatment_name || "-"}</td>
          <td class="text-left">${med.medication_name || "-"}</td>
          <td>${med.frequency || "-"}</td>
          <td class="text-left">${timing || "-"}</td>
          <td>${med.days || "-"}</td>
        </tr>
      `;
    })
    .join("");

  const html = `
    <html>
      <head>
        <meta charset="utf-8">
        <title>Medication Report</title>
        <style>
          body { font-family: Arial, sans-serif; margin: 20px; }
          table { width: 100%; border-collapse: collapse; margin-top: 20px; }
          th, td { border: 1px solid #999; padding: 8px; text-align: center; }
          th { background-color: #f0f0f0; }
          tr:nth-child(even) { background-color: #fafafa; }
          .header-content { margin-bottom: 30px; }
           .text-left {
    text-align: left;
  }
          footer { text-align: center; font-size: 11px; color: #555; margin-top: 40px; }
        </style>
      </head>
      <body>
        ${headerHTML}

        <div class="header-content">
          <p><strong>Patient Name:</strong> ${appointment.patient_name || "N/A"}</p>
          <p><strong>Appointment ID:</strong> ${appointment.appointment_unique_id}</p>
          <p><strong>Doctor:</strong> ${appointment.doctor_name || "N/A"}</p>
          <p><strong>Clinic:</strong> ${appointment.clinic_name || "N/A"} (${appointment.branch_name || "-"})</p>
          <p><strong>Date:</strong> ${new Date(appointment.appointment_date).toLocaleDateString("en-IN")}</p>
        </div>

        <table>
          <thead>
            <tr>
              <th>S.No</th>
              <th>Treatment</th>
              <th>Medication</th>
              <th>Frequency</th>
              <th>Timing</th>
              <th>Days </th>
            </tr>
          </thead>
          <tbody>
            ${rowsHTML}
          </tbody>
        </table>

        <footer>This is a system-generated report from ATIDI NRI CARE.</footer>
      </body>
    </html>
  `;

  //   Generate PDF with Puppeteer
  const tempDir = path.join(__dirname, "../temp");
  if (!fs.existsSync(tempDir)) fs.mkdirSync(tempDir, { recursive: true });
  const pdfPath = path.join(tempDir, `medications_${appointment.appointment_unique_id}.pdf`);

  //  const browser = await puppeteer.launch({
  //   headless: true,
  //   args: [
  //     "--no-sandbox",
  //     "--disable-setuid-sandbox",
  //     "--disable-dev-shm-usage",
  //     "--disable-accelerated-2d-canvas",
  //     "--disable-gpu",
  //   ],
  // });
  //     //executablePath: process.env.PUPPETEER_EXECUTABLE_PATH || "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",

  //   const page = await browser.newPage();
  //   try{
  //   await page.setContent(html, { waitUntil: "networkidle0" });
  //   await page.pdf({
  //     path: pdfPath,
  //     format: "A4",
  //     printBackground: true,
  //     margin: { top: "40px", bottom: "40px", left: "40px", right: "40px" },
  //   });
  //   } catch (err) {
  //   console.error("PDF error:", err);
  // } finally {
  //   await browser.close();
  // }

  await withPage(async (page) => {
    await page.setContent(html, {
      waitUntil: "domcontentloaded",
      timeout: 0
    });
    await page.pdf({
      path: pdfPath,
      format: "A4",
      printBackground: true,
      margin: { top: "40px", bottom: "40px", left: "40px", right: "40px" },
    });
  });

  return pdfPath;
}
async function validateImage(imageUrl) {
  if (!imageUrl) return false;
  try {
    const res = await fetch(imageUrl, { method: "HEAD" });
    // console.log("res",res);
    return res.ok && res.headers.get("content-type")?.startsWith("image");
  } catch {
    return false;
  }
}
function formatTimeSlot(timeSlot) {
  if (!timeSlot) return "";

  const parts = timeSlot.split("-");
  if (parts.length !== 2) return timeSlot;

  const start = moment(parts[0].trim(), "HH:mm");
  const end = moment(parts[1].trim(), "HH:mm");

  if (!start.isValid() || !end.isValid()) return timeSlot;

  return `${start.format("hh:mm A")} - ${end.format("hh:mm A")}`;
}

async function generateTodayAppointmentsPDF({ appointments, date, hidePatientContact }) {

  const tempDir = path.join(__dirname, "../temp");
  if (!fs.existsSync(tempDir)) fs.mkdirSync(tempDir, { recursive: true });

  const fileName = `todays-appointments-${Date.now()}.pdf`;
  const filePath = path.join(tempDir, fileName);

  const tableRows = appointments.map((appt, i) => {

    const contact = hidePatientContact
      ? ""
      : `
        <div class="phone">${appt.patient_phone || ""}</div>
        <div class="email">${appt.patient_email || ""}</div>
      `;

    return `
      <tr>
        <td class="center">${i + 1}</td>
        <td class="center">${appt.appointment_id || ""}</td>
        <td>${appt.clinic_name + (appt.branch_name ? ", " + appt.branch_name : "")}</td>
        <td class="center">${appt.patient_name || ""}</td>
        ${!hidePatientContact ? `<td class="contact">${contact}</td>` : ""}
        <td class="center">${appt.doctor_name || "Unassigned"}</td>
        <td class="center">${formatTimeSlot(appt.appointment_time_slot) || ""}</td>
      </tr>
    `;
  }).join("");

  /* Dynamic column widths */

  const colGroup = hidePatientContact
    ? `
      <colgroup>
        <col style="width:6%">
        <col style="width:15%">
        <col style="width:25%">
        <col style="width:20%">
        <col style="width:15%">
        <col style="width:19%">
      </colgroup>
    `
    : `
      <colgroup>
        <col style="width:5%">
        <col style="width:13%">
        <col style="width:22%">
        <col style="width:17%">
        <col style="width:20%">
        <col style="width:12%">
        <col style="width:11%">
      </colgroup>
    `;

  const htmlContent = `
  <html>
  <head>
  <style>

  body{
    font-family:"Segoe UI",Arial,sans-serif;
    margin:20px;
    color:#333;
  }

  .header{
    display:flex;
    justify-content:space-between;
    align-items:center;
    margin-bottom:15px;
  }

  .title{
    font-size:20px;
    font-weight:600;
    color:#2c3e50;
  }

  .date{
    font-size:12px;
    color:#777;
  }

  table{
    width:100%;
    border-collapse:collapse;
    table-layout:fixed;
  }

  th{
    background:#2f80ed;
    color:white;
    padding:8px;
    font-size:11px;
    text-align:left;
  }

  td{
    padding:7px;
    font-size:10px;
    border-bottom:1px solid #eee;
    word-wrap:break-word;
  }

  tr:nth-child(even){
    background:#f9fbfd;
  }

  .center{
    text-align:center;
  }

  .contact{
    line-height:1.4;
  }

  .phone{
    font-weight:500;
  }

  .email{
    font-size:9px;
    color:#666;
    word-break:break-all;
  }

  .footer{
    margin-top:10px;
    font-size:10px;
    color:#888;
    text-align:right;
  }

  </style>
  </head>

  <body>

  <div class="header">
    <div class="title">Today's Appointments Report</div>
    <div class="date">${date} (as of 8:00 AM)</div>
  </div>

  <table>

  ${colGroup}

  <thead>
  <tr>
    <th class="center">S.No</th>
    <th class="center">Appointment ID</th>
    <th>Clinic</th>
    <th class="center">Patient</th>
    ${!hidePatientContact ? "<th>Contact</th>" : ""}
    <th class="center">Doctor</th>
    <th class="center">Time Slot</th>
  </tr>
  </thead>

  <tbody>
  ${tableRows}
  </tbody>

  </table>

  <div class="footer">
    Generated automatically by Clinic Management System
  </div>

  </body>
  </html>
  `;

  const browser = await puppeteer.launch({
    headless: true,
    args: ["--no-sandbox", "--disable-setuid-sandbox"]
  });

  const page = await browser.newPage();
  await page.setContent(htmlContent, { waitUntil: "networkidle0" });

  await page.pdf({
    path: filePath,
    format: "A4",
    printBackground: true,
    margin: {
      top: "15mm",
      bottom: "15mm",
      left: "10mm",
      right: "10mm"
    }
  });

  await browser.close();

  return filePath;
}

module.exports = {
  generateBillPDF,
  generatePDFHeader,
  generateInvoicePDF,
  generateDoctorAppointmentsPDF,
  generateBillsPDF,
  generateMedicationReportHTML,
  generateTodayAppointmentsPDF,
  generateInvoiceId
};

// const htmlContent = `
// <html>
// <head>
//   <style>
//     body { font-family: Arial, sans-serif; color: #222; margin: 10mm; }
//     .header-table { width: 100%; border-collapse: collapse; border-bottom: 2px solid #ddd; padding-bottom: 20px; margin-bottom: 10px; }
//     .header-left, .header-right { width: 100px; vertical-align: top; padding: 0 10px 0 0; }
//     .header-left img, .header-right img { width: 100px; height: auto; }
//     .clinic-info { vertical-align: top; padding: 0 10px 0px 80px; max-width: 250px; }
//     .clinic-info h1 { margin: 0; font-size: 20px; color: #1a1a1a; font-weight: bold; }
//     .clinic-info p { margin: 2px 0 0 0; font-size: 12px; color: #555; line-height: 1.2; }
//     table { width: 100%; border-collapse: collapse; margin-top: 15px; }
//     th, td { text-align: left; padding: 8px; border-bottom: 1px solid #ddd; }
//     th { background-color: #f2f2f2; }
//     .summary { margin-top: 25px; font-size: 14px; line-height: 1.6; }
//     .footer { text-align: center; font-size: 12px; color: #777; margin-top: 40px; border-top: 1px solid #ddd; padding-top: 10px; }
//   </style>
// </head>
// <body>
//   <table class="header-table">
//     <tr>
//       <td class="header-left">${projectLogoBase64 ? `<img src="data:image/jpeg;base64,${projectLogoBase64}" alt="Project Logo" />` : ''}</td>
//       <td class="clinic-info">
//         <h1>${bill.clinic_name}</h1>
//         <p>${bill.clinic_address || ''}</p>
//         <p>${bill.clinic_phone_country_code}${bill.clinic_phone_number}, ${bill.clinic_email}</p>
//       </td>
//       <td class="header-right">${clinicLogo ? `<img src="${clinicLogo}" alt="Clinic Logo" />` : ''}</td>
//     </tr>
//   </table>
//   <h2>Bill Details</h2>
//   <p><strong>Bill ID:</strong> ${bill.bill_id}</p>
//   <p><strong>Date:</strong> ${bill.created_at}</p>
//   <p><strong>Doctor:</strong> ${bill.doctor_name}</p>
//   <p><strong>Patient:</strong> ${bill.patient_name}</p>
//   <h3>Bill Items</h3>
//   <table>
//     <thead><tr><th>Item Name</th><th>Amount (₹)</th></tr></thead>
//     <tbody>${bill.items.map(item => `<tr><td>${item.treatment_name || item.medication_name || "Unnamed"}</td><td>${Number(item.amount).toFixed(2)}</td></tr>`).join('')}</tbody>
//   </table>
//   <div class="summary">
//     <h3>Summary</h3>
//     <p><strong>Total Amount:</strong> ₹${Number(bill.total_amount).toFixed(2)}</p>
//     <p><strong>Paid Amount:</strong> ₹${Number(bill.paid_amount).toFixed(2)}</p>
//     <p><strong>Due Amount:</strong> ₹${(Number(bill.total_amount) - Number(bill.paid_amount)).toFixed(2)}</p>
//     <p><strong>Status:</strong> ${bill.status.toUpperCase()}</p>
//   </div>
//   <div class="footer">
//     <p>Thank you for choosing ATIDI NRI CARE</p>
//     <p>This is a computer-generated document. No signature required.</p>
//   </div>
// </body>
// </html>
// `;