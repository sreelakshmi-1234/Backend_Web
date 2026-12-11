const db = require("../../db");

const { body, param, validationResult } = require("express-validator");
const { formatLocalDate, getClinicNow } = require("../../utils/timeChange");
const {
  getUsersByIds,
  getDoctor,
  getClinics,
} = require("../../services/getData");
const {
  DataContextImpl,
} = require("twilio/lib/rest/api/v2010/account/recording/addOnResult/payload/data");

const clinicScheduleslots = async (req, res,next) => {
  const authuser = req.user;
  const branchId = authuser.branch_id;

  try {
    const { slots } = req.body;

    if (!branchId || !Array.isArray(slots) ) {
      return res
        .status(400)
        .json({ message: " branchId is required." });
    }

const bodyWeekNames = slots.map(s => s.week_name);

      const schedules = [];
      if(slots.length>0){
      for (const slot of slots) {

        const {
          id,
          start_time,
          end_time,
          week_name,
          break_start_time,
          break_end_time,
        } = slot;

        if (!start_time || !end_time || !week_name) {
          throw new Error(
            `Missing required fields in slot: ${JSON.stringify(slot)}`
          );
        }

        let scheduleIdToUpdate = id;

        if (!id) {
          // Check if record with same id and week_name exists
          const [[existing]] = await db.query(
            `SELECT id FROM clinic_schedule_slots WHERE clinic_id = ? AND week_name = ? `,
            [branchId, week_name]
          );
          if (existing) {
            scheduleIdToUpdate = existing.id; // update existing one instead of insert
          }
        }
     
        if (scheduleIdToUpdate) {
          // Update
          await db.query(
            `UPDATE clinic_schedule_slots 
             SET clinic_id = ?,  week_name = ?, 
                 start_time = ?, end_time = ?, break_start_time = ?, break_end_time = ?
             WHERE id = ?`,
            [
              branchId,
              week_name,
              start_time,
              end_time,
              break_start_time,
              break_end_time,
              scheduleIdToUpdate,
            ]
          );

          const [[updatedSlot]] = await db.query(
            `SELECT * FROM clinic_schedule_slots WHERE id = ?`,
            [scheduleIdToUpdate]
          );
          schedules.push(updatedSlot);
        } else {
          // Insert new
          const [insertResult] = await db.query(
            `INSERT INTO clinic_schedule_slots 
             (clinic_id, week_name, start_time, end_time, status, break_start_time, break_end_time) 
             VALUES ( ?, ?, ?, ?, 0, ?, ?)`,
            [
              branchId,
              week_name,
              start_time,
              end_time,
              break_start_time,
              break_end_time,
            ]
          );

          const [[newSlot]] = await db.query(
            `SELECT * FROM clinic_schedule_slots WHERE id = ?`,
            [insertResult.insertId]
          );
          schedules.push(newSlot);
        }
        
      }
    }
    
if (bodyWeekNames.length > 0) {
  await db.query(
    `DELETE FROM clinic_schedule_slots 
     WHERE clinic_id = ? 
     AND week_name NOT IN (${bodyWeekNames.map(() => '?').join(',')})`,
    [branchId, ...bodyWeekNames]
  );
}else{
  await db.query(
    `DELETE FROM clinic_schedule_slots 
     WHERE clinic_id = ?`,[branchId]
  );
}


      return res.status(200).json({
        success: true,
        message: "Schedules saved successfully.",
        schedules,
      });
    
  } catch (error) {
    console.error("Outer error:", error);
    // return res
    //   .status(500)
    //   .json({ message: "Server error", error: err.message });
    error.module = "administration";
    next(error);
  } 
};
const addClinicBreakOrLeave = async (req, res,next) => {
  let authuser = req.user;
  let clinic_id = authuser.branch_id;

  const { type, start_time, end_time, leave_date, id } = req.body;


  if (!type) {
    return res
      .status(400)
      .json({ success: false, message: "Missing required fields" });
  }

  try {
    if (type === "break") {
      if (!start_time || !end_time) {
        return res
          .status(400)
          .json({ message: "Missing start_time or end_time for break" });
      }

      if (id) {
        
        const [updateResult] = await db.query(
          `UPDATE clinic_breaks 
       SET  clinic_id = ?,  start_time = ?, end_time = ?, type = ?, leave_date = ?, status = 0 
       WHERE id = ?`,
          [clinic_id, start_time, end_time, type, leave_date || null, id]
        );

        return res.status(200).json({
          success: true,
          message: "Break updated successfully",
          break_id: id,
        });
      } else {
        
        const [insertResult] = await db.query(
          `INSERT INTO clinic_breaks 
       ( clinic_id,  start_time, end_time, type, leave_date, status) 
       VALUES ( ?,  ?, ?, ?, ?, 0)`,
          [clinic_id, start_time, end_time, type, leave_date || null]
        );

        return res.status(200).json({
          success: true,
          message: "Break added successfully",
          break_id: insertResult.insertId,
        });
      }
    } else if (type === "leave") {
      if (!leave_date) {
        return res
          .status(400)
          .json({ message: "Missing leave_date for leave" });
      }

      if (id) {
                const [getbreaks] = await db.query(`SELECT id FROM clinic_breaks 
                                                    WHERE  clinic_id=? AND type=?
                                                     AND leave_date=? AND status=0
                                                    `,[clinic_id,type,leave_date]);
                if(getbreaks.length>0){
                  return res.status(200).json({
                    success:false,
                    message:`Leave already saved for the date ${leave_date}`
                  })
                }
    
        const [updateResult] = await db.query(
          `UPDATE clinic_breaks 
       SET clinic_id = ?, type = ?, leave_date = ?, status = 0 
       WHERE id = ?`,
          [clinic_id, type, leave_date || null, id]
        );

        return res.status(200).json({
          success:true,
          message: "Leave updated successfully",
          break_id: id,
        });
      } else {
        const [getbreaks] = await db.query(`SELECT id FROM clinic_breaks 
                                                    WHERE  clinic_id=? AND type=?
                                                     AND leave_date=? AND status=0
                                                    `,[clinic_id,type,leave_date]);
                if(getbreaks.length>0){
                  return res.status(200).json({
                    success:false,
                    message:`Leave already saved for the date ${leave_date}`
                  })
                }
       
        const [insertResult] = await db.query(
          `INSERT INTO clinic_breaks 
       ( clinic_id,type, leave_date, status) 
       VALUES ( ?, ?, ?, 0)`,
          [clinic_id,type, leave_date || null]
        );

        return res.status(200).json({
          success:true,
          message: "Leave added successfully",
          break_id: insertResult.insertId,
        });
      }
    }
    else if (type === "week") {
      if (!start_time || !end_time) {
        return res
          .status(400)
          .json({ message: "Missing start_time or end_time for weekly off" });
      }

      if (id) {
        
        const [updateResult] = await db.query(
          `UPDATE clinic_breaks 
       SET  start_time = ?, end_time = ?, type = ?, leave_date = ?, status = 0 
       WHERE id = ?`,
          [start_time, end_time, type, leave_date || null, id]
        );

        return res.status(200).json({
          success: true,
          message: "Week updated successfully",
          break_id: id,
        });
      } else {
       
        const [insertResult] = await db.query(
          `INSERT INTO clinic_breaks 
       ( clinic_id,  start_time, end_time, type, leave_date, status) 
       VALUES ( ?, ?, ?, ?, ?, 0)`,
          [clinic_id, start_time, end_time, type, leave_date || null]
        );

        return res.status(200).json({
          success: true,
          message: "week added successfully",
          break_id: insertResult.insertId,
        });
      }
    } else {
      return res
        .status(400)
        .json({ message: 'Invalid type. Must be "break" or "week"' });
    }
  } catch (error) {
    console.error("Error adding break or leave:", error);
    // return res
    //   .status(500)
    //   .json({ message: "Server error", error: error.message });
    error.module = "administration";
    next(error);
  }
};
const getuserbreakdatalist = async (req, res,next) => {
  try {
    const authuser = req.user;
    const branchId = authuser.branch_id;
    const { type } = req.body;
    if (!branchId) {
      return res
        .status(400)
        .json({ success: false, message: "required clinic_id" });
    }
    let query = `
      SELECT *
      FROM clinic_breaks 
      WHERE clinic_id = ? 
    `;
    const params = [branchId];

    if (type) {
      query += " AND type = ?";
      params.push(type);
    }

    const [getsheduleslots] = await db.query(query, params);

    const formattedslots = getsheduleslots.map((item) => {
      item.created_at = formatLocalDate(item.created_at);
    });
    return res.status(200).json({
      success: true,
      message: "clinic slots fetched successfully",
      data: getsheduleslots,
    });
  } catch (error) {
    console.error("Error in getclinicbreakdatalist:", error);
    // return res.status(500).json({ message: "Internal server error" });
    error.module = "administration";
    next(error);
  }
};
const getclinicbreaklist = async (req, res,next) => {
  try {
    const authuser = req.user;
    const branchId = authuser.branch_id || req.body.branch_id;
  
    const [getsheduleslots] = await db.query(
      `SELECT *
       FROM clinic_schedule_slots
       WHERE clinic_id = ?`,
      [branchId]
    );

    return res.status(200).json({
      success: true,
      message:"data feteched successfully",
      data: getsheduleslots,
    });
  } catch (error) {
    console.error("Error in getuserbreaklist:", error);
    // return res.status(500).json({ message: "Internal server error" });
    error.module = "administration";
    next(error);
  }
};
const deleteclinicBreaks = async (req, res,next) => {
  const { id } = req.body;

  if (!id) {
    return res.status(400).json({ success: false, message: " ID is required." });
  }

  try {
    await db.query(`DELETE FROM clinic_breaks WHERE id = ?`, [id]);

    return res.status(200).json({ success: true, message: "clinic break/leave deleted successfully." });
  } catch (error) {
    console.error("  Error in delete clinic breaks/leave:", error);
    // return res.status(500).json({ success: false, message: "Server error." });
    error.module = "administration";
    next(error);
  }
};
const getClinicsheduleslots = async (req, res,next) => {
  const authuser = req.user;
  const branchId = authuser.branch_id;

  try {
    const [slots] = await db.query(
      "SELECT * FROM clinic_schedule_slots WHERE clinic_id = ?",
      [branchId]
    );
    const clinicSchedules = {};

    for (const slot of slots) {
      const { clinic_id, week_name } = slot;

      if (!clinicSchedules[clinic_id]) {
        clinicSchedules[clinic_id] = {
          clinic_id,
          branch_id: slot.branch_id,
          start_time: slot.start_time,
          end_time: slot.end_time,
          week_names: [week_name],
        };
      } else {
        clinicSchedules[clinic_id].week_names.push(week_name);
      }
    }

    const result = Object.values(clinicSchedules);

    res.status(200).json({
      success: true,
      message: "Data fetched successfully",
      data: result,
    });
  } catch (error) {
    console.error("Error fetching clinic schedule slots:", error);
    error.module = "administration";
    // res.status(500).json({
    //   success: false,
    //   message: "Internal server error",
    // });
    next(error);
  }
};

const getDoctorScheduleWithBreaks = async (req, res,next) => {
  const  date  = req.body?req.body.date?req.body.date:null:null;
  const clinic_id = req.body?.clinic_id ?? req.user?.branch_id ?? null;
  if (!clinic_id || !date) {
    return res
      .status(400)
      .json({ message: "clinic_id and date are required." });
  }

  try {

    const [[getdocStatus]] = await db.query(
      `SELECT doctors_apt_show, clinic_timezone FROM clinics WHERE id=?`,
      [clinic_id]
    );
    const clinicTimezone = getdocStatus?.clinic_timezone || "Asia/Kolkata";
    const checkDoctorQuery = `SELECT * FROM clinic_slot_durations WHERE clinic_id = ?`;
    const [clinicExists] = await db.query(checkDoctorQuery, [clinic_id]);

    if (clinicExists.length === 0) {
      return res
        .status(200)
        .json({
          success: true,
          message: "Clinic not found in slot durations.",
        });
    }

   
    const dayName = new Date(date).toLocaleString("en-US", { weekday: "long" });


    const scheduleQuery = `
      SELECT * FROM clinic_schedule_slots
      WHERE clinic_id = ? AND week_name = ?
    `;
    const [schedules] = await db.query(scheduleQuery, [clinic_id, dayName]);

    if (schedules.length === 0) {
      return res
        .status(200)
        .json({
          success: true,
          message: "No schedule found for this clinic on the given date.",
          doctors_visible_status: getdocStatus.doctors_apt_show,
        });
    }

  
    const scheduleWithBreaks = await Promise.all(
      schedules.map(async (schedule) => {
        const breakQuery = `
          SELECT * FROM clinic_breaks WHERE clinic_id=? AND leave_date=? 
        `;
        const [breaks] = await db.query(breakQuery, [clinic_id, date]);
        console.log(breaks);


        //console.log("breaks", breaks);
        if (breaks.length > 0) {

  return res
        .status(200)
        .json({
          success: true,
          message: "Hospital not accepting appointments for the selected date",
          doctors_visible_status: getdocStatus.doctors_apt_show,
        });
        }
        // Clinic slots remain open for general appointments without doctor
        breaks.push({
          start_time: schedule.break_start_time,
          end_time: schedule.break_end_time,
        });
        const slot_duration = clinicExists[0].duration_time;

       // console.log("schedule start_time", schedule.start_time);

       // console.log("schedule end_time", schedule.end_time);

       // console.log("slot_duration", slot_duration);
       // console.log("breaks", breaks);
        const slots = generateTimeSlots(
          schedule.start_time,
          schedule.end_time,
          slot_duration,
          breaks,
          date,
          clinicTimezone
        );
        //console.log(breaks);

        return {
          ...schedule,
          breaks,
          slots,
        };
      })
    );

    return res.status(200).json({
      success: true,
      message: "data feteched successfully",
      doctors_visible_status: getdocStatus.doctors_apt_show,
      clinic_slot_duration: clinicExists[0],
      schedule: scheduleWithBreaks,
    });
  } catch (error) {
    console.log("  Error in getDoctorScheduleWithBreaks:", error);
    // return res.status(500).json({ message: "Server error." });
    error.module = "appointments";
    next(error);
  }
};
function isSlotOverlapMoreThan30Percent(
  slotStart,
  slotEnd,
  breakStart,
  breakEnd
) {
  const overlapStart = Math.max(slotStart.getTime(), breakStart.getTime());
  const overlapEnd = Math.min(slotEnd.getTime(), breakEnd.getTime());
  const overlapDuration = Math.max(0, overlapEnd - overlapStart); 
  const slotDuration = slotEnd.getTime() - slotStart.getTime(); 

  const overlapPercentage = (overlapDuration / slotDuration) * 100;

  return overlapPercentage > 30;
}

function generateTimeSlots(startTime, endTime, slotDuration, breaks, date, clinicTimezone) {
  const slots = [];

  let [startHour, startMin] = startTime.split(":").map(Number);
  let [endHour, endMin] = endTime.split(":").map(Number);

  let start = new Date(0, 0, 0, startHour, startMin);
  let end = new Date(0, 0, 0, endHour, endMin);
  const clinicNow = getClinicNow(clinicTimezone);
  const todayStr = clinicNow.dateStr;
  while (start < end) {
    const slotStart = new Date(start);
    const slotEnd = new Date(start.getTime() + slotDuration * 60000);
    if (slotEnd > end) break;
    if (date === todayStr) {
      const slotHour = slotStart.getHours();
      const slotMin = slotStart.getMinutes();
      if (slotHour < clinicNow.hours || (slotHour === clinicNow.hours && slotMin <= clinicNow.minutes)) {
        start = slotEnd;
        continue;
      }
    }
    const skipDueToBreak = breaks.some((brk) => {
      if (!brk.start_time || !brk.end_time) return false;
      const [brkStartHour, brkStartMin] = brk.start_time.split(":").map(Number);
      const [brkEndHour, brkEndMin] = brk.end_time.split(":").map(Number);
      const breakStart = new Date(0, 0, 0, brkStartHour, brkStartMin);
      const breakEnd = new Date(0, 0, 0, brkEndHour, brkEndMin);

      return isSlotOverlapMoreThan30Percent(
        slotStart,
        slotEnd,
        breakStart,
        breakEnd
      );
    });

    // if (!skipDueToBreak) {
    //   const slotStartStr = `${String(slotStart.getHours()).padStart(
    //     2,
    //     "0"
    //   )}:${String(slotStart.getMinutes()).padStart(2, "0")}`;
    //   const slotEndStr = `${String(slotEnd.getHours()).padStart(
    //     2,
    //     "0"
    //   )}:${String(slotEnd.getMinutes()).padStart(2, "0")}`;
    //   slots.push(`${slotStartStr} - ${slotEndStr}`);
    // }
    if (!skipDueToBreak) {
      const slotStartStr = to12HourFormat(slotStart);
      const slotEndStr = to12HourFormat(slotEnd);
      slots.push(`${slotStartStr} - ${slotEndStr}`);
    }

    start = slotEnd;
  }

  return slots;
}
function to12HourFormat(date) {
  let hours = date.getHours();
  let minutes = date.getMinutes();
  const ampm = hours >= 12 ? "PM" : "AM";
  hours = hours % 12;
  hours = hours ? hours : 12; // 0 → 12
  const minutesStr = String(minutes).padStart(2, "0");
  return `${hours}:${minutesStr} ${ampm}`;
}

const updateclinicdurationslots = async (req, res,next) => {
  const authUser = req.user;

  const { duration_time, description=null } = req.body;

  let authuserId = req.user;
  const clinic_id=authuserId.branch_id;
  if (!duration_time) {
    return res
      .status(400)
      .json({ success: false, message: "duration time is required." });
  }

  try {
    await db.query(
      `UPDATE clinic_slot_durations SET  duration_time = ?, description = ? WHERE clinic_id = ?`,
      [duration_time, description, clinic_id]
    );
    return res
      .status(200)
      .json({success:true, message: "Clinic slot duration updated successfully." });
  } catch (error) {
    console.error("  Error in addClinicdurationslots:", error);
    // return res.status(500).json({ message: "Server error." });
    error.module = "administration";
    next(error);
  }
};
const getclinicDurationSlots = async (req, res,next) => {
  const authUser = req.user;
  let clinic_id;
  clinic_id = req.body?.clinic_id ?? req.user?.branch_id ?? null;
//  console.log(clinic_id);

  try {
    const [rows] = await db.query(
      `SELECT id, clinic_id, duration_time, description, created_at, updated_at 
       FROM clinic_slot_durations 
       WHERE clinic_id = ?`,
      [clinic_id]
    );

    return res.status(200).json({
      success: true,
      message: "Clinic slot durations fetched successfully.",
      data: rows,
    });
  } catch (error) {
    console.error("  Error in getDoctorDurationSlots:", error);
    // return res.status(500).json({ success: false, message: "Server error." });
    error.module = "administration";
    next(error);
  }
};

module.exports = {
  clinicScheduleslots,
  addClinicBreakOrLeave,
  getuserbreakdatalist,
  deleteclinicBreaks,
  getClinicsheduleslots,
  getDoctorScheduleWithBreaks,
  getclinicDurationSlots,
  updateclinicdurationslots,
  getclinicbreaklist,
  generateTimeSlots,
};
