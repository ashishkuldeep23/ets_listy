// Size limits shared by the validators and the Mongoose schemas, so the
// API and the database can never disagree about what is allowed.
export const LIMITS = {
  /** Any JSON request. The largest valid one (an item with every field full) is about 2 KB. */
  REQUEST_BODY_MAX_BYTES: 64 * 1024,

  USER_NAME_MAX: 60,
  /** One-time code in Google's redirect; much longer means it isn't one. */
  GOOGLE_CODE_MAX: 2048,
  EMAIL_MAX: 254,
  PASSWORD_MIN: 8,
  // bcrypt only uses the first 72 bytes of a password; longer ones would
  // silently match on their prefix, so they are rejected instead.
  PASSWORD_MAX_BYTES: 72,
  /** How long a signup's email link works. */
  ACTIVATION_LINK_HOURS: 24,
  /** Wait between emails to one address, so signup can't be used to flood someone's inbox. */
  ACTIVATION_RESEND_SECONDS: 60,

  FOLDER_NAME_MAX: 60,
  FOLDERS_PER_USER: 200,
  /** Lists one user can pin to the top of their home page. */
  PINS_PER_USER: 50,
  /** Items + groups one user can pin inside one list (pins are per user). */
  LIST_PINS_PER_LIST: 100,
  /** Deleted lists and items stay in Trash this long, then are gone for good. */
  TRASH_DAYS: 30,
  /** Trash entries shown at once (newest first). */
  TRASH_LIST: 300,

  ITEM_NAME_MAX: 100,
  ITEM_CATEGORY_MAX: 40,
  ITEM_DESCRIPTION_MAX: 500,
  ITEM_GROUP_MAX: 40,
  /** A link on an item (e.g. someone's work to share). */
  ITEM_URL_MAX: 2000,
  ITEM_PRICE_MAX: 10_000_000, // rupees
  ITEM_PRICE_UNIT_MAX: 20, // "kg", "piece", "500 g"…
  ITEM_QUANTITY_MAX: 100_000,
  ITEMS_PER_FOLDER: 1000,
  SAVED_ITEMS_PER_USER: 500,
  SEARCH_QUERY_MAX: 100,
  SHARES_PER_FOLDER: 50,
  USER_SEARCH_MIN: 2,
  USER_SEARCH_RESULTS: 8,

  CHAT_MESSAGE_MAX: 1000,
  /** Messages loaded when the chat opens. */
  CHAT_HISTORY: 50,
  /** Messages a list keeps: past this, the oldest are deleted as new ones arrive. */
  CHAT_MESSAGES_PER_FOLDER: 150,
  /** People tracked per list (bounds memory if someone floods fake guest ids). */
  PRESENCE_PER_FOLDER: 100,

  FEEDBACK_NAME_MAX: 60,
  FEEDBACK_MESSAGE_MAX: 1000,
  FEEDBACK_RATING_MIN: 1,
  FEEDBACK_RATING_MAX: 5,
  /** Newest feedback shown on the page. */
  FEEDBACK_LIST: 100,

  /** How far ahead a reminder can be set. */
  REMINDER_MAX_DAYS: 366,
  /** Devices that get my reminders; the oldest is dropped beyond this. */
  PUSH_DEVICES_PER_USER: 10,
  PUSH_ENDPOINT_MAX: 2048,
  PUSH_KEY_MAX: 256,
} as const;
