type ShopHours = { weekday: number; opens: string; closes: string; is_24_hours: boolean };

const WEEKDAYS = [
  { weekday: 1, name: "จันทร์" },
  { weekday: 2, name: "อังคาร" },
  { weekday: 3, name: "พุธ" },
  { weekday: 4, name: "พฤหัสบดี" },
  { weekday: 5, name: "ศุกร์" },
  { weekday: 6, name: "เสาร์" },
  { weekday: 0, name: "อาทิตย์" },
];

function hoursLabel(day: ShopHours | undefined, specialClosure: boolean) {
  if (specialClosure) return "ปิด · วันหยุดพิเศษ";
  if (!day) return "ปิด";
  if (day.is_24_hours) return "เปิด 24 ชั่วโมง";
  return `${day.opens.slice(0, 5)}–${day.closes.slice(0, 5)} น.`;
}

export function getShopHoursDisplay(hours: ShopHours[], closedDates: ReadonlySet<string>, today: string) {
  const todayWeekday = new Date(`${today}T12:00:00Z`).getUTCDay();
  const todayClosed = closedDates.has(today);
  const todayHours = hours.find((day) => day.weekday === todayWeekday);
  const days = WEEKDAYS.map(({ weekday, name }) => {
    const dateHours = hours.find((day) => day.weekday === weekday);
    const offset = (weekday - todayWeekday + 7) % 7;
    const date = new Date(`${today}T12:00:00Z`);
    date.setUTCDate(date.getUTCDate() + offset);
    const dateString = date.toISOString().slice(0, 10);
    return {
      weekday,
      name,
      label: hoursLabel(dateHours, closedDates.has(dateString)),
    };
  });

  return {
    today: todayClosed
      ? "ปิดวันนี้ · วันหยุดพิเศษ"
      : todayHours
        ? `วันนี้เปิด ${todayHours.is_24_hours ? "24 ชั่วโมง" : `${todayHours.opens.slice(0, 5)}–${todayHours.closes.slice(0, 5)} น.`}`
        : "ปิดวันนี้",
    days,
  };
}
