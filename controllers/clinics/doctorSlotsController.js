const db = require("../../db");
const { body, param, validationResult } = require("express-validator");
const { formatLocalDate, normalizeTimezone, getClinicNow, getClinicDate } = require('../../utils/timeChange');
const {
  getUsersByIds,
  getDoctor,
  getClinics,
} = require("../../services/getData");

const addDoctordurationslots = async (req, res,next) => {
  const authUser = req.user;
  const branch_id = req.body.branch_id? req.body.branch_id:authUser.branch_id;
  let doctor_id;
   doctor_id=req.body.doctor_id? req.body.doctor_id : '';
  if(authUser.role_id===4){
  const [[doctor]]=await db.query(`SELECT id FROM doctors WHERE user_id =?`,[authUser.id]);
   doctor_id= doctor.id;
  }
  const [getclinic_id] = await db.query(`SELECT clinic_id FROM clinics WHERE id=?`,[branch_id]);
  if(getclinic_id.length===0){
    return res
      .status(400)
      .json({success:false, message: "branch not found" });
  }
  const[getid] = await db.query(`SELECT id FROM clinics WHERE clinic_id=? AND branch_id=?`,[getclinic_id[0].clinic_id,getclinic_id[0].clinic_id]);
  if(getid.length===0){
    return res
      .status(400)
      .json({success:false, message: "clinic not found" });
  };
  const clinic_id=req.body.clinic_id?req.body.clinic_id: getid[0].id;
  const { id, duration_time, description } = req.body;

  let authuserId = req.user;
//  console.log("user_id", authuserId);
  if (!clinic_id || !doctor_id || !duration_time) {
    return res
      .status(400)
      .json({success:false, message: "clinic_id and doctor_id are required." });
  }

  try {
    if (id) {
      await db.query(
        `UPDATE doctor_slot_durations SET clinic_id = ?, branch_id = ?, doctor_id = ?, duration_time = ?, description = ? WHERE id = ?`,
        [clinic_id, branch_id, doctor_id, duration_time, description, id]
      );
      return res
        .status(200)
        .json({ message: "Doctor slot duration updated successfully." });
    } else {
      const [existing] = await db.query(
        `SELECT id FROM doctor_slot_durations WHERE clinic_id = ? AND doctor_id = ?`,
        [clinic_id, doctor_id]
      );
      if (existing.length > 0) {
        return res
          .status(409)
          .json({
            message:
              "Doctor slot duration already exists for this clinic doctor.",
          });
      }

      await db.query(
        `INSERT INTO doctor_slot_durations (clinic_id, branch_id, doctor_id, duration_time, description) VALUES (?, ?, ?, ?, ?)`,
        [clinic_id, branch_id, doctor_id, duration_time, description]
      );
      return res
        .status(201)
        .json({success:true, message: "Doctor slot duration added successfully." });
    }
  } catch (error) {
    console.error("  Error in addDoctordurationslots:", error);
    // return res.status(500).json({ message: "Server error." });
    error.module = "administration";
    next(error);
  }
};
const getDoctorDurationSlots = async (req, res,next) => {
  const authUser = req.user;
  let doctor_id;
   doctor_id=req.body.doctor_id? req.body.doctor_id : '';
  if(!doctor_id && authUser.role_id===4){
  const [[doctor]]=await db.query(`SELECT id FROM doctors WHERE user_id =?`,[authUser.id]);
   doctor_id= doctor.id;
  }
  if (!doctor_id) {
    return res
      .status(400)
      .json({ success: false, message: "doctor_id is required" });
  }

  try {
    const [rows] = await db.query(
      `SELECT id, clinic_id, branch_id, doctor_id, duration_time, description, created_at, updated_at 
       FROM doctor_slot_durations 
       WHERE doctor_id = ?`,
      [doctor_id]
    );

    return res.status(200).json({
      success: true,
      message: "Doctor slot durations fetched successfully.",
      data: rows,
    });
  } catch (error) {
    console.error("  Error in getDoctorDurationSlots:", error);
    // return res.status(500).json({ success: false, message: "Server error." });
    error.module = "administration";
    next(error);
  }
};
const deleteDoctorDurationSlot = async (req, res,next) => {
  const { id } = req.body;

  if (!id) {
    return res.status(400).json({ success: false, message: "Slot duration ID is required." });
  }

  try {
    const [existing] = await db.query(`SELECT id FROM doctor_slot_durations WHERE id = ?`, [id]);
    if (existing.length === 0) {
      return res.status(404).json({ success: false, message: "Slot duration not found." });
    }

    await db.query(`DELETE FROM doctor_slot_durations WHERE id = ?`, [id]);

    return res.status(200).json({ success: true, message: "Doctor slot duration deleted successfully." });
  } catch (error) {
    console.error("  Error in deleteDoctorDurationSlot:", error);
    // return res.status(500).json({ success: false, message: "Server error." });
    error.module = "administration";
    next(error);
  }
};


const getdoctorsheduleslots = async (req, res,next) => {
  const authuser = req.user;
  const branchId = authuser.branch_id;

  try {
    let query=`SELECT * FROM schedule_slots WHERE `;
   let  params=[];
    if (authuser.role_id === 4) {
      const [[getdoctor_id]]=await db.query(`SELECT id FROM doctors WHERE user_id=?`,[authuser.id]);
      query+=` doctor_id=?`;
      params.push(getdoctor_id.id);
    }
    else{
      query+=` branch_id=?`;
      params.push(branchId);
    }
    const [slots] = await db.query(
      query,params
    );

    const doctorSchedules = {};

    for (const slot of slots) {
      const { doctor_id,week_name } = slot;

      if (!doctorSchedules[doctor_id]) {
        // Get doctor details
        const [[doctorDetails]] = await db.query(
          "SELECT * FROM doctors WHERE id = ?",
          [doctor_id]
        );

        // Get user data using doctor.user_id
        if (doctorDetails?.user_id) {
          const [[user]] = await db.query(
            "SELECT id, full_name, email, phone_number, profile, status FROM users WHERE id = ?",
            [doctorDetails.user_id]
          );

          doctorDetails.user_data = user || null;
        } else {
          doctorDetails.user_data = null;
        }

        doctorSchedules[doctor_id] = {
          doctor_id,
          clinic_id: slot.clinic_id,
          branch_id: slot.branch_id,
          start_time: slot.start_time,
          end_time: slot.end_time,
          week_names: [week_name],
          doctor_details: doctorDetails || null,
        };
      } else {
        doctorSchedules[doctor_id].week_names.push(week_name);
      }
    }
   // Sort week names (Mon..Sun)
const weekOrder = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

Object.values(doctorSchedules).forEach(schedule => {
  schedule.week_names.sort((a, b) => weekOrder.indexOf(a) - weekOrder.indexOf(b));
});

    const result = Object.values(doctorSchedules);

    res.status(200).json({
      success: true,
      message:"data feteched successfully",
      data: result,
    });
  } catch (error) {
    console.error("Error fetching doctor schedule slots:", error);
    // res.status(500).json({
    //   success: false,
    //   message: "Internal server error",
    // });
    error.module = "administration";
    next(error);
  }
};

const doctorScheduleslots = async (req, res,next) => {
  const authuser = req.user;
  const branchId = authuser.branch_id;

  try {
    const [clinicRows] = await db.query(
      `SELECT id, clinic_id FROM clinics WHERE id = ?`,
      [branchId]
    );

    if (clinicRows.length === 0) {
      return res.status(200).json({success:true, message: "Clinic not found for branch" });
    }

    const clinicId = clinicRows[0].clinic_id;

    const [clinicMatchRows] = await db.query(
      `SELECT id FROM clinics WHERE clinic_id = ? AND branch_id = ?`,
      [clinicId, clinicId]
    );

    if (clinicMatchRows.length === 0) {
      return res.status(200).json({success:true, message: "Clinic match not found" });
    }

    const finalClinicId = clinicMatchRows[0].id;
    const { doctor_id, slots } = req.body;

    if (!doctor_id || !Array.isArray(slots) ) {
      return res
        .status(400)
        .json({ message: "doctor_id is required." });
    }

    
    
      const bodyWeekNames = [...new Set(slots.map(s => s.week_name))];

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
          // Check if record with same doctor_id and week_name exists
          const [[existing]] = await db.query(
            `SELECT id FROM schedule_slots WHERE doctor_id = ? AND week_name = ? AND branch_id = ?`,
            [doctor_id, week_name, branchId]
          );
          if (existing) {
            scheduleIdToUpdate = existing.id; // update existing one instead of insert
          }
        }

        if (scheduleIdToUpdate) {
          // Update
          await db.query(
            `UPDATE schedule_slots 
             SET clinic_id = ?, branch_id = ?, doctor_id = ?, week_name = ?, 
                 start_time = ?, end_time = ?, break_start_time = ?, break_end_time = ?
             WHERE id = ?`,
            [
              finalClinicId,
              branchId,
              doctor_id,
              week_name,
              start_time,
              end_time,
              break_start_time,
              break_end_time,
              scheduleIdToUpdate,
            ]
          );

          const [[updatedSlot]] = await db.query(
            `SELECT * FROM schedule_slots WHERE id = ?`,
            [scheduleIdToUpdate]
          );
          schedules.push(updatedSlot);
        } else {
          // Insert new
          const [insertResult] = await db.query(
            `INSERT INTO schedule_slots 
             (clinic_id, branch_id, doctor_id, week_name, start_time, end_time, status, break_start_time, break_end_time) 
             VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?)`,
            [
              finalClinicId,
              branchId,
              doctor_id,
              week_name,
              start_time,
              end_time,
              break_start_time,
              break_end_time,
            ]
          );

          const [[newSlot]] = await db.query(
            `SELECT * FROM schedule_slots WHERE id = ?`,
            [insertResult.insertId]
          );
          schedules.push(newSlot);
        }
      }
    }
// Delete days not present in request
if (bodyWeekNames.length > 0) {
  await db.query(
    `DELETE FROM schedule_slots
     WHERE doctor_id = ?
       AND branch_id = ?
       AND week_name NOT IN (${bodyWeekNames.map(() => '?').join(',')})`,
    [doctor_id, branchId, ...bodyWeekNames]
  );
}else {
  await db.query(
    `DELETE FROM schedule_slots
     WHERE doctor_id = ?
       AND branch_id = ?
       `,
    [doctor_id, branchId]
  );
}

     
      return res.status(200).json({
        success:true,
        message: "Schedules saved successfully.",
        schedules,
      });
     
  } catch (err) {
    console.error("Outer error:", err);
    // return res
    //   .status(500)
    //   .json({ message: "Server error", error: err.message });
    next(error);
  }
};

const doctorScheduleslots1 = async (req, res,next) => {
  const authuser = req.user;
  const branchId = authuser.branch_id;
  
  try {
    const [clinicRows] = await db.query(
      `SELECT id, clinic_id FROM clinics WHERE id = ?`,
      [branchId]
    );

    if (clinicRows.length === 0) {
      return res.status(200).json({success:true, message: "Clinic not found for branch" });
    }

    const clinicId = clinicRows[0].clinic_id;
   
    const [clinicMatchRows] = await db.query(
      `SELECT id FROM clinics WHERE clinic_id = ? AND branch_id = ?`,
      [clinicId, clinicId]
    );

    if (clinicMatchRows.length === 0) {
      return res.status(200).json({success:true, message: "Clinic match not found" });
    }

    const finalClinicId = clinicMatchRows[0].id;
    const [getclinicslots] = await db.query(`SELECT *
       FROM clinic_schedule_slots
       WHERE clinic_id = ?`,[branchId]);
    const { doctor_id, slots } = req.body;

    if (!doctor_id || !Array.isArray(slots) || slots.length === 0) {
      return res
        .status(400)
        .json({ message: "doctor_id and slots array are required." });
    }

    function toSeconds(timeStr) {
  const [h, m, s] = timeStr.split(":").map(Number); 
  return h * 3600 + m * 60 + s;
}
    
      
      const schedules = [];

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
          const [[existing]] = await db.query(
            `SELECT id FROM schedule_slots WHERE doctor_id = ? AND week_name = ? AND branch_id = ?`,
            [doctor_id, week_name, branchId]
          );
          if (existing) {
            scheduleIdToUpdate = existing.id; 
          }
        }

        if (scheduleIdToUpdate) {
          const clinicSlot = getclinicslots.find(s => s.week_name == week_name);
            if (!clinicSlot || !(clinicSlot.start_time) || !clinicSlot.end_time) {
              return res.status(200).json({success:false, message: `Clinic timings not found for ${week_name}`});
            }
            if (toSeconds(start_time) < toSeconds(clinicSlot.start_time) || 
                toSeconds(break_end_time) > toSeconds(clinicSlot.end_time)) {
              return res.status(200).json({success:false, message:"Timings must be inbound to clinic timings"});
            }
        
          await db.query(
            `UPDATE schedule_slots 
             SET clinic_id = ?, branch_id = ?, doctor_id = ?, week_name = ?, 
                 start_time = ?, end_time = ?, break_start_time = ?, break_end_time = ?
             WHERE id = ?`,
            [
              finalClinicId,
              branchId,
              doctor_id,
              week_name,
              start_time,
              end_time,
              break_start_time,
              break_end_time,
              scheduleIdToUpdate,
            ]
          );

          const [[updatedSlot]] = await db.query(
            `SELECT * FROM schedule_slots WHERE id = ?`,
            [scheduleIdToUpdate]
          );
          schedules.push(updatedSlot);
        } else {
         
          const clinicSlot = getclinicslots.find(s => s.week_name == week_name);
            if (!clinicSlot || !clinicSlot.start_time || !clinicSlot.end_time) {
              return res.status(200).json({success:false, message: `Clinic timings not found for ${week_name}`});
            }
            if (toSeconds(start_time) < toSeconds(clinicSlot.start_time) || 
                toSeconds(break_end_time) > toSeconds(clinicSlot.end_time)) {
              return res.status(200).json({success:false, message:"Timings must be inbound to clinic timings"});
            }

          const [insertResult] = await db.query(
            `INSERT INTO schedule_slots 
             (clinic_id, branch_id, doctor_id, week_name, start_time, end_time, status, break_start_time, break_end_time) 
             VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?)`,
            [
              finalClinicId,
              branchId,
              doctor_id,
              week_name,
              start_time,
              end_time,
              break_start_time,
              break_end_time,
            ]
          );

          const [[newSlot]] = await db.query(
            `SELECT * FROM schedule_slots WHERE id = ?`,
            [insertResult.insertId]
          );
          schedules.push(newSlot);
        }
      }

     
      return res.status(200).json({
        success:true,
        message: "Schedules saved successfully.",
        schedules,
      });
     
  } catch (error) {
    console.error("Outer error:", error);
    // return res
    //   .status(500)
    //   .json({ message: "Server error", error: error.message });
    error.module = "administration";
    next(error);
  }
};

const addDoctorBreakOrLeave = async (req, res,next) => {
  let authuser = req.user;
  let branchId = authuser.branch_id;
  const [clinicRows] = await db.query(
    `SELECT id, clinic_id, branch_id, user_id FROM clinics WHERE id = ?`,
    [branchId]
  );

  if (clinicRows.length === 0) {
    return res.status(200).json({success:true, message: "Clinic not found for branch" });
  }

  const clinicId = clinicRows[0].clinic_id;
  const branchunid = clinicRows[0].clinic_id;
  const [clinicMatchRows] = await db.query(
    `SELECT id FROM clinics WHERE clinic_id = ? AND branch_id = ?`,
    [clinicId, branchunid]
  );
 // console.log("clinicMatchRows", clinicMatchRows);

  if (clinicMatchRows.length === 0) {
    return res.status(200).json({success:true, message: "Clinic match not found" });
  }

  const finalClinicId = clinicMatchRows[0].id;
  const { doctor_id, type, start_time, end_time, leave_date, id } = req.body;

  if (!doctor_id || !type) {
    return res.status(400).json({success:false, message: "Missing required fields" });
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
          `UPDATE doctor_breaks 
       SET doctor_id = ?, clinic_id = ?, branch_id = ?, start_time = ?, end_time = ?, type = ?, leave_date = ?, status = 0 
       WHERE id = ?`,
          [
            doctor_id,
            finalClinicId,
            branchId,
            start_time,
            end_time,
            type,
            leave_date || null,
            id,
          ]
        );

        return res.status(200).json({
          success:true,
          message: "Break updated successfully",
          break_id: id,
        });
      } else {
        
        const [insertResult] = await db.query(
          `INSERT INTO doctor_breaks 
       (doctor_id, clinic_id, branch_id, start_time, end_time, type, leave_date, status) 
       VALUES (?, ?, ?, ?, ?, ?, ?, 0)`,
          [
            doctor_id,
            finalClinicId,
            branchId,
            start_time,
            end_time,
            type,
            leave_date || null,
          ]
        );

        return res.status(200).json({
          success:true,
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
       
        const [getbreaks] = await db.query(`SELECT id FROM doctor_breaks 
                                            WHERE doctor_id=? AND branch_id=? AND type=?
                                             AND leave_date=? AND status=0 
                                            `,[doctor_id,branchId,type,leave_date]);
        if(getbreaks.length>0){
          return res.status(200).json({
            success:false,
            message:`Leave already saved for the date ${leave_date}`
          })
        }
        const [updateResult] = await db.query(
          `UPDATE doctor_breaks 
       SET doctor_id = ?, clinic_id = ?, branch_id = ?, type = ?, leave_date = ?, status = 0 
       WHERE id = ?`,
          [doctor_id, finalClinicId, branchId, type, leave_date || null, id]
        );

        return res.status(200).json({
          success:true,
          message: "Leave updated successfully",
          break_id: id,
        });
      } else {
        const [getbreaks] = await db.query(`SELECT id FROM doctor_breaks 
                                            WHERE doctor_id=? AND branch_id=? AND type=?
                                             AND leave_date=? AND status=0
                                            `,[doctor_id,branchId,type,leave_date]);
        if(getbreaks.length>0){
          return res.status(200).json({
            success:false,
            message:`Leave already saved for the date ${leave_date}`
          })
        }
                                            
     
        const [insertResult] = await db.query(
          `INSERT INTO doctor_breaks 
       (doctor_id, clinic_id, branch_id, type, leave_date, status) 
       VALUES (?, ?, ?, ?, ?, 0)`,
          [doctor_id, finalClinicId, branchId, type, leave_date || null]
        );

        return res.status(200).json({
          success:true,
          message: "Leave added successfully",
          break_id: insertResult.insertId,
        });
      }
    } else if (type === "week") {
      if (!start_time || !end_time) {
        return res
          .status(400)
          .json({ message: "Missing start_time or end_time for weekly off" });
      }

      if (id) {
       
        const [updateResult] = await db.query(
          `UPDATE doctor_breaks 
       SET doctor_id = ?, clinic_id = ?, branch_id = ?, start_time = ?, end_time = ?, type = ?, leave_date = ?, status = 0 
       WHERE id = ?`,
          [
            doctor_id,
            finalClinicId,
            branchId,
            start_time,
            end_time,
            type,
            leave_date || null,
            id,
          ]
        );

        return res.status(200).json({
          success:true,
          message: "Week updated successfully",
          break_id: id,
        });
      } else {
       
        const [insertResult] = await db.query(
          `INSERT INTO doctor_breaks 
       (doctor_id, clinic_id, branch_id, start_time, end_time, type, leave_date, status) 
       VALUES (?, ?, ?, ?, ?, ?, ?, 0)`,
          [
            doctor_id,
            finalClinicId,
            branchId,
            start_time,
            end_time,
            type,
            leave_date || null,
          ]
        );

        return res.status(200).json({
          success:true,
          message: "week added successfully",
          break_id: insertResult.insertId,
        });
      }
    } else {
      return res
        .status(400)
        .json({ message: 'Invalid type. Must be "break", "leave", or "week"' });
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

const getbranchuserslist = async (req, res,next) => {
  let { limit =10,offset=1} = req.body;
  const offsett = (offset-1)*limit;
  limit = offsett+limit;
//  console.log(offsett,"limit",limit,"offset",offsett)
  try {
    const authUser = req.user;
    const current_user_id = req.user.id;
    let derivedBranchId;
     derivedBranchId = req.body?.branch_id ?? req.user?.branch_id ?? null;
    if ([1, 6, 7, 8].includes(authUser.role_id) && !derivedBranchId) {
       return res.status(200).json({success:false, message: "Missing branch_id" });
    }
    const userType = req.body.userType || "all"; 

  
    const [clinicRows] = await db.query(
      `SELECT id, clinic_id, branch_id, user_id FROM clinics WHERE id = ?`,
      [derivedBranchId]
    );

    if (clinicRows.length === 0) {
      return res.status(200).json({success:true, message: "Clinic not found for branch" });
    }

    const clinicId = clinicRows[0].clinic_id;
    const branchId = clinicRows[0].branch_id;
    const adminUserId = clinicRows[0].user_id;

  
    const [clinicMatchRows] = await db.query(
      `SELECT id FROM clinics WHERE clinic_id = ? AND branch_id = ?`,
      [clinicId, branchId]
    );

    if (clinicMatchRows.length === 0) {
      return res.status(200).json({success:true, message: "Clinic match not found" });
    }

    const finalClinicId = clinicMatchRows[0].id;

    let users = [];

   
    if (userType === "doctors" || userType === "all") {
      let doctors =[];
      const isDocFilter = userType === "all" ? "AND users.is_a_doctor=0" : "";
      if(authUser.role_id===7){
        [doctors] = await db.query(
        `SELECT 
           doctors.id AS record_id, 'doctor' AS role,
           doctors.branch_id, doctors.clinic_id,doctors.designation,doctors.bio AS description,clinics.clinic_name,clinics.branch_name,
           users.id AS user_id, users.full_name, users.email, users.phone_number, users.profile, users.status, users.is_a_doctor
         FROM doctors 
          JOIN users ON doctors.user_id = users.id ${isDocFilter}
         JOIN clinics ON  doctors.branch_id = clinics.id AND users.status=0
         WHERE doctors.branch_id = ?  AND users.delete_status = 0 ORDER BY users.created_at ASC`,
        [derivedBranchId]
      );
      }
      else{
       [doctors] = await db.query(
        `SELECT 
           doctors.id AS record_id, 'doctor' AS role,
           doctors.branch_id, doctors.clinic_id,doctors.designation,doctors.bio AS description,clinics.clinic_name,clinics.branch_name,
           users.id AS user_id, users.full_name, users.email, users.phone_number, users.profile, users.status, users.is_a_doctor
         FROM doctors 
         JOIN users ON doctors.user_id = users.id ${isDocFilter}
          LEFT JOIN clinics ON  doctors.branch_id = clinics.id
         WHERE doctors.branch_id = ?  AND users.delete_status = 0 ORDER BY users.status ASC, users.full_name ASC`,
        [derivedBranchId]
      );
    }
      users.push(...doctors);
    }

    
    if (userType === "receptionists" || userType === "all") {
      const [receptionists] = await db.query(
        `SELECT 
           receptionists.id AS record_id, 'receptionist' AS role,
           receptionists.branch_id, receptionists.clinic_id,
           users.id AS user_id, users.full_name, users.email, users.phone_number, users.profile, users.status
         FROM receptionists 
         LEFT JOIN users ON receptionists.user_id = users.id
         WHERE receptionists.branch_id = ?  AND users.delete_status =0  ORDER BY users.status ASC, users.full_name ASC`,
        [derivedBranchId]
      );
      users.push(...receptionists);
    }
    if (userType === "admin" || userType === "all") {
      const [adminRows] = await db.query(
        `SELECT 
     users.id AS record_id, 'admin' AS role,
     clinics.branch_id, clinics.clinic_id, clinics.id AS clinic_table_id, clinics.person_name,
     users.id AS user_id, users.full_name, users.email, users.phone_number, users.profile, users.status,users.is_a_doctor
   FROM clinics 
    JOIN clinics mc ON clinics.clinic_id = mc.branch_id
    LEFT JOIN clinic_admins ca ON mc.id=ca.clinic_id
    LEFT JOIN users  ON  ca.user_id = users.id
   WHERE clinics.id = ? AND users.delete_status =0  ORDER BY users.status ASC, users.full_name ASC `,
        [derivedBranchId]
      );
 //  console.log()
      if (adminRows.length > 0) {
        const formatted = adminRows.map(item =>{
          return {
            ...item,
            current_user:item.user_id===current_user_id?"yes":"no",
          }
        })
        users.push(...formatted);
      }
    }
    const page_count = Math.ceil(users.length/10);
    users.sort((a, b) => a.status - b.status);
    const finalusers = users.slice(offsett,limit);
    const [[clinicdetails]]= await db.query(`SELECT id AS clinic_id,clinic_logo,clinic_city,clinic_location,clinic_name,branch_name,doctors_apt_show,brief,user_ratings_total,rating FROM clinics WHERE id=? `,[derivedBranchId]);
    const [clinic_images] = await db.query(`SELECT id,clinic_images FROM clinic_images WHERE status=0 AND clinic_id=?`,[derivedBranchId]);
    return res.status(200).json({
      success: true,
      message: "data feteched successfully",
      clinics: clinicdetails ? {
        clinic_id: clinicdetails.clinic_id,
        clinic_name: clinicdetails.clinic_name,
        branch_name: clinicdetails.branch_name,
        clinic_logo: clinicdetails.clinic_logo,
        clinic_location: clinicdetails.clinic_location,
        clinic_city: clinicdetails.clinic_city,
        clinic_description: clinicdetails.brief,
        doctors_visible_status: clinicdetails.doctors_apt_show,
        clinic_images: clinic_images
      } : null,
      google_rating: clinicdetails ? clinicdetails.rating : null,
      google_rating_count: clinicdetails ? clinicdetails.user_ratings_total : null,
      page_count: page_count,
      users: finalusers
    });
  } catch (error) {
    console.error("Error in getbranchuserslist:", error);
    // return res.status(500).json({ message: "Internal server error" });
    error.module = "administration";
    next(error);
  }
};

const getuserbreaklist = async (req, res,next) => {
  try {
    const authuser = req.user;
    const branchId = authuser.branch_id || req.body.branch_id;
    const { doctor_id } = req.body;

   
    const [clinicRows] = await db.query(
      `SELECT id, clinic_id, branch_id, user_id FROM clinics WHERE id = ?`,
      [branchId]
    );

    if (clinicRows.length === 0) {
      return res.status(200).json({success:true, message: "Clinic not found for branch" });
    }

    const clinicId = clinicRows[0].clinic_id;
    const branchunid = clinicRows[0].clinic_id;

   
    const [clinicMatchRows] = await db.query(
      `SELECT id FROM clinics WHERE clinic_id = ? AND branch_id = ?`,
      [clinicId, branchunid]
    );

    if (clinicMatchRows.length === 0) {
      return res.status(200).json({success:true, message: "Clinic match not found" });
    }

    const finalClinicId = clinicMatchRows[0].id;

   
    const [getsheduleslots] = await db.query(
      `SELECT ss.*, u.id AS user_id, u.full_name AS full_name, u.email, u.phone_number, u.status
       FROM schedule_slots ss
       LEFT JOIN doctors d ON ss.doctor_id = d.id
       LEFT JOIN users u ON d.user_id = u.id
       WHERE ss.clinic_id = ? AND ss.branch_id = ? AND ss.doctor_id = ?`,
      [finalClinicId, branchId, doctor_id]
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

const getuserbreakdatalist = async (req, res,next) => {
  try {
    const authuser = req.user;
    const branchId = authuser.branch_id;
    const { doctor_id, type } = req.body; 

  
    const [clinicRows] = await db.query(
      `SELECT id, clinic_id, branch_id, user_id FROM clinics WHERE id = ?`,
      [branchId]
    );

    if (clinicRows.length === 0) {
      return res.status(200).json({success:true, message: "Clinic not found for branch" });
    }

    const clinicId = clinicRows[0].clinic_id;
    const branchunid = clinicRows[0].clinic_id;

  
    const [clinicMatchRows] = await db.query(
      `SELECT id FROM clinics WHERE clinic_id = ? AND branch_id = ?`,
      [clinicId, branchunid]
    );

    if (clinicMatchRows.length === 0) {
      return res.status(200).json({success:true, message: "Clinic match not found" });
    }

    const finalClinicId = clinicMatchRows[0].id;

  
    let query = `
      SELECT db.*, u.id AS user_id, u.full_name AS full_name, u.email, u.phone_number, u.status
      FROM doctor_breaks db
      LEFT JOIN doctors d ON db.doctor_id = d.id 
      LEFT JOIN users u ON d.user_id = u.id
      WHERE db.clinic_id = ? AND db.branch_id = ? AND db.doctor_id = ?
    `;
    const params = [finalClinicId, branchId, doctor_id];

    if (type) {
      query += " AND db.type = ?";
      params.push(type);
    }

    const [getsheduleslots] = await db.query(query, params);

    const formattedslots = getsheduleslots.map(item=>{
      if(item.leave_date){
      item.leave_date = formatLocalDate(item.leave_date);
    }
    item.created_at=formatLocalDate(item.created_at);
    
    
    })
    return res.status(200).json({
      success: true,
      message:"doctor slots fetched successfully",
      data: getsheduleslots,
    });
  } catch (error) {
    console.error("Error in getuserbreakdatalist:", error);
    // return res.status(500).json({ message: "Internal server error" });
    error.module = "administration";
    next(error);
  }
};
const deleteDoctorBreaks = async (req, res,next) => {
  const { id } = req.body;

  if (!id) {
    return res.status(400).json({ success: false, message: " ID is required." });
  }

  try {
    await db.query(`DELETE FROM doctor_breaks WHERE id = ?`, [id]);

    return res.status(200).json({ success: true, message: "Doctor break deleted successfully." });
  } catch (error) {
    console.error("  Error in delete Doctor breaks:", error);
    // return res.status(500).json({ success: false, message: "Server error." });
    error.module = "administration";
    next(error);
  }
};
const deleteuser = async (req, res,next) => {
  try {
    const { user_id } = req.body;

    if (!user_id) {
      return res
        .status(400)
        .json({ success: false, message: "Missing user_id in request body" });
    }
    const [existingUser] = await db.query(`SELECT id FROM users WHERE id = ?`, [
      user_id,
    ]);

    if (existingUser.length === 0) {
      return res
        .status(200)
        .json({ success: false, message: "User not found" });
    }
    await db.query(`UPDATE users SET delete_status = 1 WHERE id = ?`, [
      user_id,
    ]);

    return res
      .status(200)
      .json({
        success: true,
        message: "User deleted successfully (soft delete)",
      });
  } catch (error) {
    console.error("Error deleting user:", error);
    // return res
    //   .status(500)
    //   .json({
    //     success: false,
    //     message: "Internal server error",
    //     error: error.message,
    //   });
    error.module = "administration";
    next(error);
  }
};
const activeandInactiveuser = async (req, res,next) => {
  try {
    const { user_id, status } = req.body;

    if (typeof user_id === "undefined" || typeof status === "undefined") {
      return res
        .status(400)
        .json({
          success: false,
          message: "Missing user_id or status in request body",
        });
    }

    const [existingUser] = await db.query(`SELECT id FROM users WHERE id = ?`, [
      user_id,
    ]);

    if (existingUser.length === 0) {
      return res
        .status(200)
        .json({ success: false, message: "User not found" });
    }

    await db.query(`UPDATE users SET status = ? WHERE id = ?`, [
      status,
      user_id,
    ]);

    const statusMessage =
      status === 0
        ? "User activated successfully"
        : "User deactivated successfully";

    return res.status(200).json({ success: true, message: statusMessage });
  } catch (error) {
    console.error("Error updating user status:", error);
    // return res.status(500).json({
    //   success: false,
    //   message: "Internal server error",
    //   error: error.message,
    // });
    error.module = "administration";
    next(error);
  }
};

function normalizeTimeTo24H(timeStr) {
  if (!timeStr) return "";
  let clean = timeStr.trim();
  const match = clean.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?$/i);
  if (!match) return clean;
  let hours = parseInt(match[1], 10);
  const minutes = match[2];
  const ampm = match[4]?.toUpperCase();
  if (ampm === "PM" && hours < 12) hours += 12;
  if (ampm === "AM" && hours === 12) hours = 0;
  return `${String(hours).padStart(2, "0")}:${minutes}:00`;
}

const getDoctorScheduleWithBreaks = async (req, res,next) => {
  const { doctor_id, date } = req.body;

  if (!doctor_id || !date) {
    return res
      .status(400)
      .json({ message: "doctor_id and date are required." });
  }

  try {
    
    const checkDoctorQuery = `SELECT * FROM doctor_slot_durations WHERE doctor_id = ?`;
    const [doctorExists] = await db.query(checkDoctorQuery, [doctor_id]);

    if (doctorExists.length === 0) {
      return res
        .status(200)
        .json({ message: "Doctor not found in slot durations." });
    }

  
    const dayName = new Date(date).toLocaleString("en-US", { weekday: "long" });

    
    const scheduleQuery = `
      SELECT * FROM schedule_slots
      WHERE doctor_id = ? AND week_name = ?
    `;
  
    const [schedules] = await db.query(scheduleQuery, [doctor_id, dayName]);

    if (schedules.length === 0) {
      return res
        .status(200)
        .json({
          message: "No schedule found for this doctor on the given date.",
        });
    }
    const [leaves] = await db.query(`SELECT * FROM doctor_breaks WHERE doctor_id =? AND leave_date=? AND type='leave'`, [doctor_id,date]);
    const [clinicleaves] = await db.query(`SELECT * FROM clinic_breaks WHERE clinic_id=? AND leave_date=?`,[schedules[0].branch_id,date])
    if(leaves.length>0 || clinicleaves.length>0){
      return res
        .status(200)
        .json({
          message: clinicleaves.length>0?"Hospital not accepting appointments for the selected date.":"Hospital not accepting appointments",
        });
    }

    const targetBranchId = schedules[0]?.branch_id || req.body.clinic_id || req.body.branch_id || req.user?.branch_id;
    let clinicTimezone = "Asia/Kolkata";
    if (targetBranchId) {
      try {
        const [[clinicRow]] = await db.query("SELECT clinic_timezone FROM clinics WHERE id = ?", [targetBranchId]);
        if (clinicRow?.clinic_timezone) {
          clinicTimezone = clinicRow.clinic_timezone;
        }
      } catch (tzErr) {
        console.error("Error fetching clinic timezone for slots:", tzErr);
      }
    }
   
    const scheduleWithBreaks = await Promise.all(
      schedules.map(async (schedule) => {
        const breakQuery = `
          SELECT * FROM doctor_breaks WHERE leave_date=?  AND doctor_id=?
        `;
        const [breaks] = await db.query(breakQuery, [date,doctor_id]);
        const [appointmentBreaks] = await db.query(
          `SELECT 
             a.id, a.appointment_id,
             IFNULL(ar.doctor_id, a.doctor_id) AS doctor_id,
             IFNULL(ar.rescheduled_date, a.appointment_date) AS appointment_date,
             IFNULL(ar.rescheduled_time_slot, a.appointment_time_slot) AS appointment_time_slot
           FROM appointments a
           LEFT JOIN appointments_reschedule ar 
             ON ar.appointment_id = a.id AND ar.status IN (0, 1) AND ar.delete_status = 0
           WHERE a.delete_status = 0 
             AND a.status IN (0, 1, 2, 4)
             AND IFNULL(ar.doctor_id, a.doctor_id) = ?
             AND IFNULL(ar.rescheduled_date, a.appointment_date) = ?`,
          [doctor_id, date]
        );
        appointmentBreaks.forEach((item) => {
          if (!item.appointment_time_slot) return;
          const parts = item.appointment_time_slot.split("-");
          if (parts.length === 2) {
            const bs = normalizeTimeTo24H(parts[0]);
            const be = normalizeTimeTo24H(parts[1]);
            if (bs && be) {
              breaks.push({
                start_time: bs,
                end_time: be,
              });
            }
          }
        });   
          breaks.push({
          start_time: schedule.end_time,
          end_time: schedule.break_start_time?schedule.break_start_time:schedule.end_time, 
        });           
        //  breaks.push({ 
        //   start_time: schedule.break_start_time,
        //   end_time: schedule.break_end_time,
        // });
        const slot_duration = doctorExists[0].duration_time;

        // console.log("schedule start_time", schedule.start_time);

        // console.log("schedule end_time", schedule.end_time);

        // console.log("slot_duration", slot_duration);
        // console.log("breaks", breaks);
        const slots = generateTimeSlots(
          schedule.start_time,
          schedule.break_end_time?schedule.break_end_time:schedule.end_time,
          //schedule.end_time,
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
      success:true,
      message:"data feteched successfully",
      doctor_slot_duration: doctorExists[0],
      schedule: scheduleWithBreaks,
    });
  } catch (error) {
    console.error("  Error in getDoctorScheduleWithBreaks:", error);
    // return res.status(500).json({ message: "Server error." });
    error.module = "administration";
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
  hours = hours ? hours : 12; 
  const minutesStr = String(minutes).padStart(2, "0");
  return `${hours}:${minutesStr} ${ampm}`;
}


module.exports = {
  getuserbreakdatalist,
  getDoctorDurationSlots,
  deleteDoctorDurationSlot,
  deleteuser,
  getbranchuserslist,
  activeandInactiveuser,
  getuserbreaklist,
  addDoctorBreakOrLeave,
  deleteDoctorBreaks,
  addDoctordurationslots,
  getdoctorsheduleslots,
  doctorScheduleslots,
  getDoctorScheduleWithBreaks,
  generateTimeSlots,
  normalizeTimeTo24H,
};
