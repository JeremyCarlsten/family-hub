// @ts-check

import { execFileSync } from "node:child_process"

/**
 * Desktop push notifications for the local orchestrator's escalations. Best
 * effort: a notification that can't be shown is logged, never fatal, since
 * the escalation itself is already on GitHub.
 *
 * @typedef {import("../github/writer.mjs").Notification} Notification
 */

/** Windows PowerShell's AppUserModelID, so the toast shows without registering an app. */
const POWERSHELL_APP_ID = "{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\\WindowsPowerShell\\v1.0\\powershell.exe"

// Title and body arrive through the environment, so no text is ever parsed as script.
const WINDOWS_TOAST = `
[Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] > $null
$xml = [Windows.UI.Notifications.ToastNotificationManager]::GetTemplateContent([Windows.UI.Notifications.ToastTemplateType]::ToastText02)
$text = $xml.GetElementsByTagName('text')
$text.Item(0).AppendChild($xml.CreateTextNode($env:FACTORY_NOTIFY_TITLE)) > $null
$text.Item(1).AppendChild($xml.CreateTextNode($env:FACTORY_NOTIFY_BODY)) > $null
[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier('${POWERSHELL_APP_ID}').Show([Windows.UI.Notifications.ToastNotification]::new($xml))
`

/** @param {Notification} notification */
export function notifyDesktop({ title, body }) {
  console.log(`\u0007🔔 ${title}: ${body}`)
  try {
    if (process.platform === "win32") {
      execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", WINDOWS_TOAST], {
        env: { ...process.env, FACTORY_NOTIFY_TITLE: title, FACTORY_NOTIFY_BODY: body },
        stdio: "ignore",
      })
    } else if (process.platform === "darwin") {
      execFileSync(
        "osascript",
        ["-e", "on run argv", "-e", "display notification (item 2 of argv) with title (item 1 of argv)", "-e", "end run", title, body],
        { stdio: "ignore" },
      )
    } else {
      execFileSync("notify-send", [title, body], { stdio: "ignore" })
    }
  } catch (error) {
    console.log(`(Couldn't show a desktop notification: ${/** @type {Error} */ (error).message})`)
  }
}
