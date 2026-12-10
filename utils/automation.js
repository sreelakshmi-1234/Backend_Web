const cron = require("node-cron");
const { getnoshowappointments,
  followupaptmails,
  cleanFolder,
  updateClinicRating,
  generateTodayAppointmentsPDFapi,
  generateTodayAppointmentsPDFapiwithsms
} = require("../controllers/automation/autmationController");
const {processSettlements } = require('../controllers/cashfree/payoutsController');
const fs = require("fs");
const path = require("path");
require("dotenv");

// Schedule every midnight IST
cron.schedule(
  "0 0 * * *",
//  "* * * * *",
  async () => {
    const nowIST = new Date().toLocaleString("en-US", { timeZone: "Asia/Kolkata" });
    console.log(`  Running cron job at IST: ${nowIST}`);
   if(process.env.ENVIRONMENT=="prod"){
    const tasks = [
      { name: "Update Appointments", fn: getnoshowappointments },
      { name: "Notify Followups", fn: followupaptmails },
   ];

    const results = await Promise.allSettled(tasks.map(task => task.fn()));

    results.forEach((result, index) => {
      const taskName = tasks[index].name;
      if (result.status === "fulfilled") {
        console.log(`  ${taskName} completed successfully`);
      } else {
        console.error(`  ${taskName} failed:`, result.reason);
      }
    });

    console.log("  Midnight tasks finished.\n");
  }
  },
  { timezone: "Asia/Kolkata" }
);

// clinic payouts 
// cron.schedule(
  //"* * * * *",
  // "0 0 * * *",
//   "*/1 * * * *",
//    async () => {
//   console.log("  Running settlement job...");
//   await processSettlements();
// });

cron.schedule(
  "0 10 * * *",
  async () => {
    console.log("Running settlement job...");
    await processSettlements();
  },
  {
    timezone: "Asia/Kolkata",
  }
);

//   Folders to clean (relative to project root)
const foldersToClean = [
  path.join(__dirname,"..","controllers", "admin_user", "temp"),
  path.join(__dirname,"..","temp"),
  path.join(__dirname,"..","controllers", "tmp_reports"),
];


cron.schedule("0 */6 * * *", () => {
  console.log("  Running folder cleanup job at", new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }));
  foldersToClean.forEach(cleanFolder);
});

// Refresh clinic Google ratings & timings once a month (1st of every month at 3:00 AM IST)
cron.schedule(
  "0 0 3 1 * *",
  async () => {
    const nowIST = new Date().toLocaleString("en-US", { timeZone: "Asia/Kolkata" });
    console.log(`  Running cron job : ${nowIST}`);
    if(process.env.ENVIRONMENT=="prod"){
    const tasks = [
      { name: "Update Clinic Ratings", fn: updateClinicRating },
   ];

    const results = await Promise.allSettled(tasks.map(task => task.fn()));

    results.forEach((result, index) => {
      const taskName = tasks[index].name;
      if (result.status === "fulfilled") {
        console.log(`  ${taskName} completed successfully`);
      } else {
        console.error(`  ${taskName} failed:`, result.reason);
      }
    });
  }
    console.log(" tasks finished.\n");
  },
  { timezone: "Asia/Kolkata" }
);

cron.schedule("0 8 * * *", async () => {
 console.log("  Running Send Todays Appointments job...");
 if(process.env.ENVIRONMENT=="prod"){
  // await generateTodayAppointmentsPDFapi();
   await generateTodayAppointmentsPDFapiwithsms();
 }
}, {
  timezone: "Asia/Kolkata"
});
