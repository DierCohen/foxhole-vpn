// Where the device is, for a post of Foxhole's news meant only for some countries (news.ts `countries`): Iran, Russia,
// both or neither, told by what the device itself says, and nothing asked of the internet (an address looked up there
// would be the VPN's, or that of another VPN under it):
// - its time zone: Asia/Tehran is Iran's alone, and Russia's zones are Russia's;
// - on a phone, the country of the mobile network it's on, else its SIM's (Android tells any app that: Phone.kt);
// - the country picked in Split tunneling → Your country's sites direct (split.ts).
// Any one of them is enough: a post for Iran is better shown to an Iranian abroad who keeps Tehran's time than missed
// by someone in Iran whose phone is set otherwise. Nothing of it is sent anywhere: it's read again as the news are
// looked at, and what's kept of the news (news.ts countryKey) has only that the device has been in a country.
import { countryOf, currentSplit } from "./split.js";

/** The countries a post can be for (news.ts), as ISO 3166 writes them: Iran and Russia. */
export const COUNTRIES: readonly string[] = ["IR", "RU"];

/** Each one's time zones, as IANA's tzdata has them (zone.tab), and their old names. */
const ZONES: Record<string, readonly string[]> = {
  IR: ["Asia/Tehran", "Iran"],
  RU: [
    "Europe/Kaliningrad", "Europe/Moscow", "W-SU", "Europe/Kirov", "Europe/Volgograd", "Europe/Astrakhan", "Europe/Saratov", "Europe/Ulyanovsk",
    "Europe/Samara", "Asia/Yekaterinburg", "Asia/Omsk", "Asia/Novosibirsk", "Asia/Barnaul", "Asia/Tomsk", "Asia/Novokuznetsk", "Asia/Krasnoyarsk",
    "Asia/Irkutsk", "Asia/Chita", "Asia/Yakutsk", "Asia/Khandyga", "Asia/Vladivostok", "Asia/Ust-Nera", "Asia/Magadan", "Asia/Sakhalin",
    "Asia/Srednekolymsk", "Asia/Kamchatka", "Asia/Anadyr",
  ],
};

/** What the device says of where it is. */
export interface Signs {
  zone?: string | null; // its time zone, by IANA's name ("Asia/Tehran")
  network?: string | null; // a phone's mobile network's country (else its SIM's), ISO 3166 in either case; none: not a phone, or neither
  split?: string | null; // the country picked for split tunneling, as split.ts countryOf has it ("ir", "ru")
}

/** The countries (COUNTRIES) `signs` put the device in: any of them says so. Pure. */
export function whereOf(signs: Signs): string[] {
  const said = [signs.network, signs.split].map((c) => (typeof c === "string" ? c.toUpperCase() : ""));
  return COUNTRIES.filter((c) => said.includes(c) || (!!signs.zone && ZONES[c].includes(signs.zone)));
}

let zone: string | undefined; // this computer's, read once: Node doesn't see it change till it starts again
/** This Node's time zone; "" where it has no Intl (Android's is built without ICU: the phone tells its own). */
function localZone(): string {
  if (zone === undefined) {
    try {
      zone = Intl.DateTimeFormat().resolvedOptions().timeZone ?? "";
    } catch {
      zone = "";
    }
  }
  return zone;
}

/**
 * Where this device is now (whereOf): on Android by what `phone` says (its time zone and its mobile network's
 * country, from Phone.kt), else by this computer's time zone; and by split tunneling's country, either way (`split`:
 * the one in force, unless given: a quick command of the terminal's takes up no rules, and gives the saved one's).
 */
export function whereHere(phone: { zone?: string; network?: string } = {}, split: string | null = countryOf(currentSplit())): string[] {
  return whereOf({ zone: phone.zone || localZone(), network: phone.network, split });
}
