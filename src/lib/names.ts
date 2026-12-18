/**
 * Names that may start with a title ("Pastor Tunde Alemeru"): greetings say
 * "Pastor Tunde", and initials skip the title ("TA", not "PT").
 */
const TITLES = new Set(["pastor", "pst", "rev", "reverend", "dr", "evangelist", "deacon", "deaconess", "elder", "bishop", "apostle", "prophet", "prophetess", "minister", "mr", "mrs", "miss", "ms"]);

function parts(full: string) {
  const words = full.trim().split(/\s+/).filter(Boolean);
  const titled = words.length > 2 && TITLES.has(words[0]!.toLowerCase().replace(/\.$/, ""));
  return { title: titled ? words[0]! : null, rest: titled ? words.slice(1) : words };
}

/** "Pastor Tunde Alemeru" → "Pastor Tunde"; "Grace Adeyemi" → "Grace". */
export function firstName(full: string) {
  const { title, rest } = parts(full);
  return title ? `${title} ${rest[0]}` : (rest[0] ?? "");
}

/** "Pastor Tunde Alemeru" → "TA"; "Grace Adeyemi" → "GA". */
export function initialsOf(full: string) {
  return parts(full)
    .rest.slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");
}
