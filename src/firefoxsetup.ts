// How to turn on Firefox's VPN for an account, step by step: the window's wizard opens it from its "Turn on Firefox's
// VPN" dialog (Mozilla answers 403 till an account has, once, in Firefox: controller.js #checkEntitled). Its words and
// the step pictures (assets/firefox) reach the window through the Controller (firefoxSetup); the phone's and TV's
// dialog (Alerts.kt FirefoxHowTo) has the same words, and the same pictures, copied into the app by prepare.mjs.

/**
 * The steps, as the relay's and the bridge's (relaysetup.ts STEPS, bridgesetup.ts BRIDGE_STEPS): **…** marks what to
 * look for on screen (bold). `shots` are the step's pictures in assets/firefox (a missing one is simply not shown).
 * The last step's Finish is the dialog's Check again.
 */
export const FIREFOX_STEPS = [
  {
    title: "Open Firefox",
    short: "Firefox",
    lines: [
      "Open Firefox, signed in to this Mozilla account.",
      "These steps go best from an IP address outside Iran and Russia.",
    ],
    shots: ["step-1.png"], // Firefox signed in: its account menu, with the account's email
  },
  {
    title: "Open about:config",
    short: "about:config",
    lines: [
      "Is there a **VPN** button at the right of Firefox's toolbar? Then skip to step 4.",
      "If not, type **about:config** in the address bar and press Enter.",
      "Click **Accept the Risk and Continue**.",
    ],
    shots: ["step-2.png"], // about:config's warning, with its Accept the Risk and Continue button
  },
  {
    title: "Show the VPN button",
    short: "VPN button",
    lines: [
      "Search for **browser.ipProtection.enabled**.",
      "Set it to **true**: double-click it, or click its toggle button at the right.",
      "The **VPN** button shows in Firefox's toolbar.",
    ],
    shots: ["step-3.png"], // browser.ipProtection.enabled found, set to true
  },
  {
    title: "Click Get started",
    short: "Get started",
    lines: [
      "Click the **VPN** button in Firefox's toolbar, then **Get started**.",
      "Then click **Check again** below.",
    ],
    shots: ["step-4.png"], // Firefox's VPN panel, opened from the VPN button, with its Get started button
  },
];
