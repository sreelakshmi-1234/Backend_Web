const db = require("../../db");
const { generateTimeSlots: generateDoctorSlots, normalizeTimeTo24H } = require("./doctorSlotsController");
const { generateTimeSlots: generateClinicSlots } = require("./clinicSlotsController");

const getSlotAvailability = async (req, res, next) => {
  const { clinic_id, doctor_id, start_date, end_date } = req.body;
  const dates = getDateRange(start_date, end_date);

  if (!clinic_id || !dates || (doctor_id != null && !Number.isInteger(Number(doctor_id)))) {
    return res.status(400).json({
      success: false,
      message: "clinic_id, start_date, and end_date are required; date range must be no more than 31 days.",
    });
  }

  try {
    const availability = doctor_id
      ? await getDoctorAvailability(Number(doctor_id), dates, clinic_id)
      : await getClinicAvailability(Number(clinic_id), dates);

    return res.status(200).json({ success: true, availability });
  } catch (error) {
    error.module = "appointments";
    next(error);
  }
};

function getDateRange(startDate, endDate) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate || "") ||
      !/^\d{4}-\d{2}-\d{2}$/.test(endDate || "")) {
    return null;
  }

  const start = new Date(`${startDate}T00:00:00Z`);
  const end = new Date(`${endDate}T00:00:00Z`);
  if (
    Number.isNaN(start.getTime()) ||
    Number.isNaN(end.getTime()) ||
    start.toISOString().slice(0, 10) !== startDate ||
    end.toISOString().slice(0, 10) !== endDate
  ) {
    return null;
  }
  const dayCount = Math.floor((end - start) / 86400000) + 1;
  if (!Number.isInteger(dayCount) || dayCount < 1 || dayCount > 31) {
    return null;
  }

  return Array.from({ length: dayCount }, (_, index) => {
    const date = new Date(start.getTime() + index * 86400000);
    return date.toISOString().slice(0, 10);
  });
}

async function getDoctorAvailability(doctorId, dates, clinicId) {
  const [doctorDurations] = await db.query(
    "SELECT * FROM doctor_slot_durations WHERE doctor_id = ?",
    [doctorId],
  );
  if (doctorDurations.length === 0) {
    return dates.map((date) => ({ date, status: "closed", available_slots: 0 }));
  }

  const results = [];
  for (const date of dates) {
    const dayName = getWeekday(date);
    const [schedules] = await db.query(
      "SELECT * FROM schedule_slots WHERE doctor_id = ? AND week_name = ?",
      [doctorId, dayName],
    );
    if (schedules.length === 0) {
      results.push({ date, status: "closed", available_slots: 0 });
      continue;
    }

    const branchId = schedules[0].branch_id || clinicId;
    const [[clinic]] = await db.query(
      "SELECT clinic_timezone FROM clinics WHERE id = ?",
      [branchId],
    );
    const timezone = clinic?.clinic_timezone || "Asia/Kolkata";
    const [doctorLeaves] = await db.query(
      "SELECT * FROM doctor_breaks WHERE doctor_id = ? AND leave_date = ? AND type = 'leave'",
      [doctorId, date],
    );
    const [clinicLeaves] = await db.query(
      "SELECT * FROM clinic_breaks WHERE clinic_id = ? AND leave_date = ?",
      [branchId, date],
    );
    if (doctorLeaves.length > 0 || clinicLeaves.length > 0) {
      results.push({ date, status: "closed", available_slots: 0 });
      continue;
    }

    const [doctorBreaks] = await db.query(
      "SELECT * FROM doctor_breaks WHERE doctor_id = ? AND leave_date = ?",
      [doctorId, date],
    );
    const [appointments] = await db.query(
      `SELECT IFNULL(ar.rescheduled_time_slot, a.appointment_time_slot) AS appointment_time_slot
       FROM appointments a
       LEFT JOIN appointments_reschedule ar
         ON ar.appointment_id = a.id AND ar.status IN (0, 1) AND ar.delete_status = 0
       WHERE a.delete_status = 0
         AND a.status IN (0, 1, 2, 4)
         AND IFNULL(ar.doctor_id, a.doctor_id) = ?
         AND IFNULL(ar.rescheduled_date, a.appointment_date) = ?`,
      [doctorId, date],
    );

    let availableSlots = 0;
    for (const schedule of schedules) {
      const baseBreaks = doctorBreaks.map((item) => ({
        start_time: item.start_time,
        end_time: item.end_time,
      }));
      baseBreaks.push({
        start_time: schedule.end_time,
        end_time: schedule.break_start_time || schedule.end_time,
      });

      const appointmentBreaks = appointments.flatMap((item) => {
        if (!item.appointment_time_slot) return [];
        const parts = item.appointment_time_slot.split("-");
        if (parts.length !== 2) return [];
        const start = normalizeTimeTo24H(parts[0]);
        const end = normalizeTimeTo24H(parts[1]);
        return start && end ? [{ start_time: start, end_time: end }] : [];
      });

      const generate = (breaks) =>
        generateDoctorSlots(
          schedule.start_time,
          schedule.break_end_time || schedule.end_time,
          doctorDurations[0].duration_time,
          breaks,
          date,
          timezone,
        ).length;

      availableSlots += generate([...baseBreaks, ...appointmentBreaks]);
    }

    results.push({
      date,
      status: availableSlots > 0 ? "available" : "fully_booked",
      available_slots: availableSlots,
    });
  }
  return results;
}

async function getClinicAvailability(clinicId, dates) {
  const [[clinicInfo]] = await db.query(
    "SELECT clinic_timezone FROM clinics WHERE id = ?",
    [clinicId],
  );
  const [durations] = await db.query(
    "SELECT * FROM clinic_slot_durations WHERE clinic_id = ?",
    [clinicId],
  );
  if (durations.length === 0) {
    return dates.map((date) => ({ date, status: "closed", available_slots: 0 }));
  }

  const results = [];
  for (const date of dates) {
    const [schedules] = await db.query(
      "SELECT * FROM clinic_schedule_slots WHERE clinic_id = ? AND week_name = ?",
      [clinicId, getWeekday(date)],
    );
    if (schedules.length === 0) {
      results.push({ date, status: "closed", available_slots: 0 });
      continue;
    }

    const [breaks] = await db.query(
      "SELECT * FROM clinic_breaks WHERE clinic_id = ? AND leave_date = ?",
      [clinicId, date],
    );
    if (breaks.length > 0) {
      results.push({ date, status: "closed", available_slots: 0 });
      continue;
    }

    const count = schedules.reduce((total, schedule) => {
      const scheduleBreaks = [{
        start_time: schedule.break_start_time,
        end_time: schedule.break_end_time,
      }];
      return total + generateClinicSlots(
        schedule.start_time,
        schedule.end_time,
        durations[0].duration_time,
        scheduleBreaks,
        date,
        clinicInfo?.clinic_timezone || "Asia/Kolkata",
      ).length;
    }, 0);

    results.push({
      date,
      status: count > 0 ? "available" : "fully_booked",
      available_slots: count,
    });
  }
  return results;
}

function getWeekday(date) {
  return new Date(`${date}T00:00:00Z`).toLocaleString("en-US", {
    weekday: "long",
    timeZone: "UTC",
  });
}

module.exports = { getSlotAvailability };
