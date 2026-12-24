// Every word the owner sees: in Telegram, and on the page. The page's are HTML; nothing from outside goes in here.

const list = (labels: string[]) => labels.join(', ');

const botEn = {
  waiting: (others: string[]) =>
    others.length
      ? `Waiting for your messages. Also waiting: ${list(others)}. Reply to a message to answer the session that sent it.`
      : 'Waiting for your messages.',
  closed: (unread: number) => (unread ? `No longer waiting. Messages it did not read: ${unread}. Send them again when a session is waiting.` : 'No longer waiting for messages.'),
  status: (all: string[]) => `Waiting for your messages: ${list(all)}.`,
  text_only: 'Only text can be received for now.',
  which: 'Which session is this for?',
  which_closed: 'The session that sent that is closed. Where should this go?',
  passed: (label: string) => `Passed to ${label}.`,
  gone: 'That session is closed.',
  too_late: 'This message was already passed on, or is no longer kept.',
  limit: 'After about 20 messages in a row, Claude Code stops answering until something is typed in the session itself, on the computer.',
};
type BotText = typeof botEn;
const botHe: BotText = {
  waiting: (others) =>
    others.length ? `מחכה להודעות שלך. מחכים גם: ${list(others)}. כדי לענות לסשן מסוים, השב (Reply) להודעה שלו.` : 'מחכה להודעות שלך.',
  closed: (unread) => (unread ? `כבר לא מחכה להודעות. הודעות שלא נקראו: ${unread}. שלח אותן שוב כשיהיה סשן שמחכה.` : 'כבר לא מחכה להודעות.'),
  status: (all) => `מחכים להודעות שלך: ${list(all)}.`,
  text_only: 'כרגע אפשר לקבל רק טקסט.',
  which: 'לאיזה סשן זה מיועד?',
  which_closed: 'הסשן ששלח את ההודעה הזו נסגר. לאן להעביר?',
  passed: (label) => `הועבר אל ${label}.`,
  gone: 'הסשן הזה נסגר.',
  too_late: 'ההודעה הזו כבר הועברה, או שהיא לא שמורה יותר.',
  limit: 'אחרי כ-20 הודעות ברצף, Claude Code מפסיק לענות עד שכותבים משהו בסשן עצמו, במחשב.',
};
export const BOT_TEXTS = { en: botEn, he: botHe };

const en = {
  dir: 'ltr',
  kicker: 'Telegram messages',
  title: 'Work with Claude from Telegram',
  beta: 'Beta',
  lead: 'Messages you write to your bot will go to a Claude session open in this project. Claude will do what you wrote and answer in Telegram.',
  allow: 'Allow this project',
  project: 'Project',
  how: 'Every session asks once before it starts waiting. When several are waiting, reply to a message to answer the session that sent it; for a new message, the bot asks where it should go.',
  risks: 'What can go wrong',
  risk: [
    ['Whoever holds your phone can operate Claude on this computer.', 'The same goes for anyone who gets into your Telegram account. The server checks the account, not who is typing.'],
    ['Claude works on your real files, with the session\'s permissions.', 'In Manual mode Claude Code asks on the computer before edits and most commands, so work may stop until you are back. In auto mode it hardly asks: a message can change files right away. Do not switch a waiting session to bypassPermissions: nothing asks you there.'],
    ['Text by other people can mislead Claude.', 'A forwarded or quoted message is marked as information, but that is not a guarantee. Text you paste looks like your own words.'],
    ['Messages pass through Telegram.', 'Chats with bots are not end-to-end encrypted, and whoever has the bot\'s token can read them. Do not send passwords.'],
  ],
  plugin: 'Claude Code\'s own Telegram plugin is on and uses the same bot. A bot can have only one reader, so turn that plugin off, or use another bot here.',
  reader: 'From now on this bot\'s messages are read here while a session is waiting. Another program that reads the same bot will clash with it.',
  events: 'This button also adds one line to Claude Code\'s settings, which turns on MCP events (beta) in all sessions. Every session still asks before it starts waiting. A copy of the settings file is kept next to it.',
  agree: 'I have read this and understand the risks',
  approve: 'Allow',
  reject: 'Not now',
  approved_list: 'Approved projects',
  none: 'No project is approved. Messages are not read.',
  remove: 'Remove',
  waiting: 'Waiting now',
  nobody: 'No session is waiting.',
  events_off: 'No project is approved. You can also turn off MCP events in Claude Code.',
  events_off_button: 'Turn off events',
  done: 'Done',
  close_help: 'The page closes automatically after 15 minutes without use.',
  notice: {
    approved: 'Approved. Go back to Claude, and it will ask once to start waiting.',
    approved_new: 'Approved. MCP events are now on too, so open a new session in this project and write: wait for my Telegram messages.',
    approved_manual: 'Approved, but Claude Code\'s settings could not be changed. Add this line under "env" in the file, and open a new session:',
    changed: 'Saved. A session that was waiting there stops within a moment.',
    events_off: 'MCP events are off for new sessions.',
    events_off_failed: 'Claude Code\'s settings could not be changed. Remove this line manually:',
    agree: 'Check the box under the risks first.',
  },
  local: 'This page is open on this computer only.',
  closed: 'You can close this tab.',
  rejected: 'Nothing was saved.',
  expired: 'This link was already used, or the page has closed. Ask Claude to open it again.',
};
export type Text = typeof en;
const he: Text = {
  dir: 'rtl',
  kicker: 'הודעות מטלגרם',
  title: 'לעבוד עם Claude מטלגרם',
  beta: 'בטא',
  lead: 'הודעות שתכתוב לבוט שלך יגיעו לסשן פתוח של Claude בפרויקט הזה. Claude יבצע את מה שכתבת ויענה בטלגרם.',
  allow: 'אישור לפרויקט הזה',
  project: 'פרויקט',
  how: 'כל סשן מבקש אישור פעם אחת לפני שהוא מתחיל לחכות. כשכמה סשנים מחכים, השב (Reply) להודעה כדי לענות לסשן ששלח אותה. בהודעה חדשה הבוט ישאל לאן להעביר.',
  risks: 'מה יכול להשתבש',
  risk: [
    ['מי שמחזיק בטלפון שלך יכול להפעיל את Claude במחשב הזה.', 'כך גם מי שנכנס לחשבון הטלגרם שלך. השרת בודק את החשבון, ולא מי מקליד.'],
    ['Claude עובד על הקבצים האמיתיים, עם ההרשאות של הסשן.', 'במצב Manual, ‏Claude Code שואל במחשב לפני עריכות ורוב הפקודות, ולכן העבודה עשויה להיעצר עד שתחזור. במצב auto הוא כמעט לא שואל, והודעה יכולה לשנות קבצים מיד. אל תעבור ל-bypassPermissions בסשן שמחכה: שם שום דבר לא שואל אותך.'],
    ['טקסט של אנשים אחרים יכול להטעות את Claude.', 'הודעה שהעברת או ציטטת מסומנת כמידע, אבל זו לא ערובה. טקסט שהדבקת נראה כמו מילים שלך.'],
    ['ההודעות עוברות דרך טלגרם.', 'שיחות עם בוטים לא מוצפנות מקצה לקצה, ומי שיש לו הטוקן של הבוט יכול לקרוא אותן. אל תשלח סיסמאות.'],
  ],
  plugin: 'התוסף הרשמי של טלגרם ל-Claude Code מופעל ומשתמש באותו בוט. לבוט יכול להיות רק קורא אחד, ולכן צריך לכבות את התוסף או להשתמש כאן בבוט אחר.',
  reader: 'מעכשיו ההודעות של הבוט נקראות כאן כל עוד יש סשן שמחכה. תוכנה אחרת שקוראת מאותו בוט תתנגש עם זה.',
  events: 'הכפתור גם מוסיף להגדרות של Claude Code שורה אחת, שמפעילה אירועי MCP (בטא) בכל הסשנים. כל סשן עדיין שואל לפני שהוא מתחיל לחכות. עותק של קובץ ההגדרות נשמר לידו.',
  agree: 'קראתי והבנתי את הסיכונים',
  approve: 'אשר',
  reject: 'לא עכשיו',
  approved_list: 'פרויקטים מאושרים',
  none: 'אין פרויקט מאושר. ההודעות לא נקראות.',
  remove: 'הסר',
  waiting: 'מחכים עכשיו',
  nobody: 'אין סשן שמחכה.',
  events_off: 'אין פרויקט מאושר. אפשר גם לכבות את אירועי MCP ב-Claude Code.',
  events_off_button: 'כבה אירועים',
  done: 'סיימתי',
  close_help: 'העמוד נסגר מעצמו אחרי 15 דקות בלי שימוש.',
  notice: {
    approved: 'אושר. חזור ל-Claude: הוא יבקש אישור אחד כדי להתחיל לחכות.',
    approved_new: 'אושר. הפעלנו עכשיו גם אירועי MCP, ולכן צריך סשן חדש: פתח אותו בפרויקט הזה וכתוב: תחכה להודעות שלי מטלגרם.',
    approved_manual: 'אושר, אבל לא הצלחנו לשנות את ההגדרות של Claude Code. הוסף את השורה הזו תחת "env" בקובץ, ופתח סשן חדש:',
    changed: 'נשמר. סשן שחיכה שם יפסיק תוך רגע.',
    events_off: 'אירועי MCP כבויים בסשנים חדשים.',
    events_off_failed: 'לא הצלחנו לשנות את ההגדרות של Claude Code. מחק את השורה הזו בעצמך:',
    agree: 'קודם סמן את התיבה שמתחת לסיכונים.',
  },
  local: 'העמוד הזה פתוח רק במחשב הזה.',
  closed: 'אפשר לסגור את הלשונית.',
  rejected: 'לא נשמר כלום.',
  expired: 'כבר השתמשו בקישור הזה, או שהעמוד נסגר. בקש מ-Claude לפתוח אותו שוב.',
};
export const TEXTS = { en, he };
export type Lang = keyof typeof TEXTS;
