

const formatLocalDate = (dateStr) => {
  if (!dateStr) return "";
  const str = String(dateStr);
  const hasTime = str.includes(" ");
  const isoString = hasTime
    ? str.replace(" ", "T") + "Z"
    : str + "T05:30:00Z";

  const utc = new Date(isoString);
  if (isNaN(utc.getTime())) return str;

  // Convert to local time
  const local = new Date(utc.getTime() - utc.getTimezoneOffset() * 60000);

  const day = String(local.getDate()).padStart(2, "0");
  const shortMonthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun",
                           "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const month = shortMonthNames[local.getMonth()];
  const year = local.getFullYear();

  return `${day}-${month}-${year}`;
};
const convertToIndiaTime = (datetimeString) => {
 
  const date = new Date(datetimeString + " UTC");

  // Convert to India Time
  const options = { timeZone: "Asia/Kolkata" };
  const indiaDate = new Date(date.toLocaleString("en-US", options));

  // Format parts
  const day = indiaDate.getDate().toString().padStart(2, "0");
  const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun",
                      "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const month = monthNames[indiaDate.getMonth()];
  const year = indiaDate.getFullYear();

  let hours = indiaDate.getHours();
  const minutes = indiaDate.getMinutes().toString().padStart(2, "0");
  const ampm = hours >= 12 ? "PM" : "AM";
  hours = hours % 12 || 12;
  const time = `${hours.toString().padStart(2, "0")}:${minutes} ${ampm}`;

  return `${day}-${month}-${year} - ${time}`;
};

const normalizeTimezone = (tz) => {
  if (!tz || typeof tz !== "string") return "Asia/Kolkata";
  const trimmed = tz.trim();
  if (trimmed === "Kolkata" || trimmed === "IST" || trimmed.toLowerCase() === "asia/kolkata") {
    return "Asia/Kolkata";
  }
  try {
    Intl.DateTimeFormat(undefined, { timeZone: trimmed });
    return trimmed;
  } catch {
    return "Asia/Kolkata";
  }
};

const getClinicDate = (timezone) => {
  const tz = normalizeTimezone(timezone);
  try {
    const formatter = new Intl.DateTimeFormat("en-CA", {
      timeZone: tz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
    return formatter.format(new Date()); // Formats as YYYY-MM-DD
  } catch {
    return new Date().toISOString().split("T")[0];
  }
};

const getClinicNow = (timezone) => {
  const tz = normalizeTimezone(timezone);
  try {
    const dateStr = getClinicDate(tz);
    const timeFormatter = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      hour: "numeric",
      minute: "numeric",
      hour12: false,
    });
    const parts = timeFormatter.formatToParts(new Date());
    const hourPart = parts.find((p) => p.type === "hour")?.value || "0";
    const minutePart = parts.find((p) => p.type === "minute")?.value || "0";
    return {
      dateStr,
      hours: parseInt(hourPart, 10),
      minutes: parseInt(minutePart, 10),
    };
  } catch {
    const now = new Date();
    return {
      dateStr: now.toISOString().split("T")[0],
      hours: now.getHours(),
      minutes: now.getMinutes(),
    };
  }
};

const calculateClinicDateRange = (dateRange, timezone) => {
  const tz = normalizeTimezone(timezone);
  const todayStr = getClinicDate(tz);
  let startDate = "1970-01-01",
    endDate = todayStr;

  if (
    !dateRange ||
    typeof dateRange !== "string" ||
    dateRange.trim() === "" ||
    dateRange.trim().toLowerCase() === "all" ||
    dateRange.trim().toLowerCase() === "pick_a_date"
  ) {
    return { startDate, endDate };
  }

  const normRange = dateRange.trim().toLowerCase().replace(/ /g, "_");

  if (/^\d{4}-\d{2}-\d{2}$/.test(normRange)) {
    return { startDate: normRange, endDate: normRange };
  }

  if (/^\d{4}-\d{2}-\d{2},\d{4}-\d{2}-\d{2}$/.test(normRange)) {
    const [s, e] = normRange.split(",");
    return { startDate: s, endDate: e };
  }

  const [y, m, d] = todayStr.split("-").map(Number);
  const today = new Date(Date.UTC(y, m - 1, d));

  switch (normRange) {
    case "today":
      return { startDate: todayStr, endDate: todayStr };
    case "this_week": {
      const day = today.getUTCDay() || 7;
      const start = new Date(Date.UTC(y, m - 1, d - day + 1));
      const end = new Date(Date.UTC(y, m - 1, d - day + 7));
      return {
        startDate: start.toISOString().split("T")[0],
        endDate: end.toISOString().split("T")[0],
      };
    }
    case "next_week": {
      const day = today.getUTCDay() || 7;
      const start = new Date(Date.UTC(y, m - 1, d - day + 8));
      const end = new Date(Date.UTC(y, m - 1, d - day + 14));
      return {
        startDate: start.toISOString().split("T")[0],
        endDate: end.toISOString().split("T")[0],
      };
    }
    case "this_month": {
      const start = new Date(Date.UTC(y, m - 1, 1));
      const end = new Date(Date.UTC(y, m, 0));
      return {
        startDate: start.toISOString().split("T")[0],
        endDate: end.toISOString().split("T")[0],
      };
    }
    case "last_month": {
      const start = new Date(Date.UTC(y, m - 2, 1));
      const end = new Date(Date.UTC(y, m - 1, 0));
      return {
        startDate: start.toISOString().split("T")[0],
        endDate: end.toISOString().split("T")[0],
      };
    }
    default:
      return { startDate, endDate };
  }
};

module.exports = {
  formatLocalDate,
  convertToIndiaTime,
  normalizeTimezone,
  getClinicDate,
  getClinicNow,
  calculateClinicDateRange,
};
