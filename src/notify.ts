// The system's own notifications from the terminal (the TUI, foxhole proxy, foxhole global; the desktop app's are
// Electron's, the phone's Android's): where this system shows none, or over SSH, where it isn't the one in front of
// the user, the terminal's (OSC 9, which many show as one, and its bell).
import { spawn } from "node:child_process";
import { bridgeHost, bridgeWay, parseBridge } from "./bridge.js";
import { bridgesOf, loadSettings } from "./settings.js";
import { isSpent, type WayKey } from "./usage.js";
import { workerWhy } from "./worker.js";

// Windows has no command for one: Windows' own PowerShell asks for it (a toast, as from PowerShell, whose name Windows
// knows), its words in the environment, so nothing in them is read as code
const TOAST = [
  "$null = [Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime]",
  "$x = [Windows.UI.Notifications.ToastNotificationManager]::GetTemplateContent([Windows.UI.Notifications.ToastTemplateType]::ToastText02)",
  "$t = $x.GetElementsByTagName('text')",
  "$null = $t.Item(0).AppendChild($x.CreateTextNode($env:FOXHOLE_NOTE_TITLE))",
  "$null = $t.Item(1).AppendChild($x.CreateTextNode($env:FOXHOLE_NOTE_BODY))",
  "[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier('{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\\WindowsPowerShell\\v1.0\\powershell.exe').Show([Windows.UI.Notifications.ToastNotification]::new($x))",
].join("; ");

/** The command that shows a notification on `platform`. Pure. */
export function notifyCommand(title: string, body: string, platform: NodeJS.Platform = process.platform): { cmd: string; args: string[]; env?: Record<string, string> } {
  if (platform === "win32") return { cmd: "powershell.exe", args: ["-NoProfile", "-NonInteractive", "-Command", TOAST], env: { FOXHOLE_NOTE_TITLE: title, FOXHOLE_NOTE_BODY: body } };
  if (platform === "darwin")
    return { cmd: "osascript", args: ["-e", "on run argv", "-e", "display notification (item 2 of argv) with title (item 1 of argv)", "-e", "end run", title, body] };
  return { cmd: "notify-send", args: ["--app-name=Foxhole", "--", title, body] };
}

/** Shows a notification; quietly none, where nothing can show one. */
export function notify(title: string, body: string): void {
  let told = false;
  const byTerminal = () => {
    if (told || !process.stdout.isTTY) return;
    told = true;
    process.stdout.write(`\x07\x1b]9;${`${title}: ${body}`.replace(/[\x00-\x1f\x7f]/g, " ")}\x07`);
  };
  if (process.env.SSH_CONNECTION) return byTerminal();
  const { cmd, args, env } = notifyCommand(title, body);
  // none here (no notify-send), or it couldn't (no desktop: a server's console; root's): the terminal's
  spawn(cmd, args, { stdio: "ignore", windowsHide: true, env: { ...process.env, ...env } })
    .on("error", byTerminal)
    .on("exit", (code) => code !== 0 && byTerminal())
    .unref();
}

/**
 * What to say of `links`, the user's bridges whose Workers must be updated now (bridgewatch.ts news): the developer's
 * reason, where they say one, and which bridges, where there are several. As the window's notification (controller.js #tellBridges).
 */
export function bridgeNeeds(links: readonly string[]): string {
  const many = links.length > 1;
  const why = workerWhy() ?? (many ? "Your bridges need new code in their Workers to keep working." : `Your bridge ${bridgeHost(links[0])} needs new code in its Worker to keep working.`);
  return many ? `${why} Bridges to update: ${links.map(bridgeHost).join(", ")}.` : why;
}

/**
 * What to say as a way's found spent (usage.ts onUsage), if it's one of the user's bridges: its requests are up for
 * the day, and whether another goes on (`left`); null for another way. As the window's notification (controller.js #usageSaid).
 */
export function bridgeOut(key: WayKey): { title: string; body: string; left: boolean } | null {
  const env = parseBridge(process.env.FOXHOLE_BRIDGE?.trim()); // used alone (serverlist.ts bridgeInUse)
  const links = env ? [env] : bridgesOf(loadSettings());
  const link = links.find((l) => bridgeWay(l) === key);
  if (!link) return null;
  const next = links.find((l) => bridgeWay(l) !== key && !isSpent(bridgeWay(l)));
  const name = bridgeHost(link);
  const body = next
    ? `Your bridge ${name} has spent its 100,000 requests for today: Foxhole goes on through ${bridgeHost(next)}.`
    : links.length > 1
      ? "Your bridges have spent their requests for today: they work again after midnight UTC (03:30 in Tehran)."
      : `Your bridge ${name} has spent its 100,000 requests for today: it works again after midnight UTC (03:30 in Tehran).`;
  return { title: "Cloudflare bridge ran out", body, left: !!next };
}
