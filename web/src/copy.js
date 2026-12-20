// House style: no em dashes or en dashes in anything the reader sees.
// The personas are asked to avoid them too; this catches the stragglers.
export function cleanCopy(text) {
  return String(text)
    .replace(/[ \t]*\u2014[ \t]*/g, ", ")
    .replace(/[ \t]*\u2013[ \t]*/g, "-")
    .replace(/ +,/g, ",")
    .replace(/ {2,}/g, " ")
    .replace(/(^|\n)[ \t]*,[ \t]*/g, "$1");
}
