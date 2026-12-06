// The curated daily verse list: one reference per calendar slot (a LEAP-year calendar, Jan 1 = slot 0 ... Dec 31 = slot 365),
// plus the movable-day specials. References only; the text comes from the BSB source via tools/build-verses.mjs.
// Format: "Book 3:16" or "Book 3:16-17" (a range stays inside one chapter, at most 3 verses). "Psalm" is the display name for Psalms.

export const MONTHS = [
  // January
  ['Lamentations 3:22-23', 'Psalm 119:105', 'Proverbs 3:5-6', 'Isaiah 40:31', 'Philippians 4:13', 'Joshua 1:9', 'Psalm 46:2', 'Jeremiah 29:11', 'Matthew 6:33', 'Romans 8:28',
    'Psalm 23:4', 'Isaiah 41:10', 'John 3:16', 'Psalm 118:24', 'Colossians 3:23', 'Proverbs 16:3', '2 Corinthians 5:17', 'Psalm 27:5', 'Galatians 6:9', 'Hebrews 11:1',
    'Micah 6:8', 'Psalm 37:4', 'Ephesians 2:8-9', 'Isaiah 26:3', '1 Peter 5:7', 'Psalm 62:5-6', 'Matthew 11:28-30', 'Proverbs 4:23', 'James 1:5', 'Psalm 34:8', 'Deuteronomy 31:6'],
  // February (29)
  ['Psalm 139:14', '1 John 4:19', '1 John 4:7', 'Romans 12:12', 'Psalm 19:14', 'Proverbs 17:17', 'John 15:12', 'Ephesians 4:32', 'Psalm 51:10', 'Colossians 3:12-14',
    'Proverbs 18:24', '1 John 3:18', 'Romans 5:8', '1 Corinthians 13:13', 'John 15:13', 'Philippians 2:3-4', 'Proverbs 27:17', 'Ecclesiastes 4:9-10', 'Galatians 5:22-23', '1 Thessalonians 5:11',
    'Hebrews 10:24', 'Proverbs 15:1', 'Romans 12:10', 'James 1:19', 'Psalm 16:11', 'Proverbs 12:25', '1 Corinthians 16:14', 'Zephaniah 3:17', 'Numbers 6:24-26'],
  // March
  ['Psalm 121:7-8', 'Isaiah 43:2', 'Philippians 4:6-7', 'Psalm 55:22', 'Matthew 6:34', 'Romans 15:13', 'Psalm 94:19', 'Proverbs 31:25', 'Isaiah 40:28-29', 'Psalm 30:5',
    '2 Timothy 1:7', 'Exodus 14:14', 'Psalm 91:1-2', 'Isaiah 55:8-9', 'Romans 8:38-39', 'Psalm 56:3', 'Deuteronomy 31:8', 'Psalm 73:26', 'Proverbs 19:21', 'John 14:27',
    'Psalm 90:12', 'Ecclesiastes 3:1', 'Isaiah 30:15', 'Psalm 40:2', 'Matthew 5:14-16', 'Psalm 143:8', 'John 16:33', 'Proverbs 11:25', '1 Corinthians 15:58', 'Psalm 126:5-6', 'Isaiah 43:19'],
  // April
  ['Song of Solomon 2:11-12', 'Psalm 96:11-12', 'Genesis 8:22', 'Matthew 6:28-29', 'Isaiah 35:1', 'Romans 6:4', 'Psalm 8:3-4', 'Job 12:7-8', 'Psalm 65:11', 'Ephesians 3:20',
    'Colossians 3:1-2', 'Psalm 33:5', '1 Peter 1:3', 'John 11:25-26', 'Philippians 3:13-14', 'Psalm 100:4-5', 'Revelation 21:5', '2 Corinthians 4:16', 'Psalm 130:5-6', 'John 10:10',
    'Hebrews 12:1-2', 'Psalm 145:8-9', 'Matthew 7:7-8', 'Romans 12:2', 'Psalm 147:3', 'Isaiah 58:11', 'John 8:12', 'Proverbs 24:3-4', 'Psalm 92:12-13', 'Galatians 2:20'],
  // May
  ['Psalm 90:17', 'Proverbs 22:6', 'Psalm 127:3', 'Deuteronomy 6:6-7', 'Joshua 24:15', 'Proverbs 31:26', 'Isaiah 49:15', 'Psalm 103:13', 'Ephesians 6:4', 'Proverbs 1:8',
    'Exodus 20:12', 'Luke 18:16', 'Psalm 139:13', '1 Samuel 1:27', '3 John 1:4', 'Proverbs 17:6', 'Isaiah 66:13', 'Psalm 78:4', 'Proverbs 14:26', 'Matthew 19:14',
    'Psalm 71:17-18', 'Proverbs 20:7', '2 Timothy 1:5', 'Psalm 112:1-2', 'Deuteronomy 11:19', 'Philippians 1:3', 'Proverbs 10:1', 'Luke 2:52', 'Psalm 25:4-5', 'Colossians 3:20-21', 'Psalm 115:14-15'],
  // June
  ['Genesis 1:1', 'Psalm 95:6-7', 'Isaiah 40:26', 'Job 37:14', 'Psalm 8:9', 'Romans 1:20', 'Genesis 1:31', 'Psalm 104:24', 'Nehemiah 8:10', 'Psalm 126:3',
    'Proverbs 17:22', 'Habakkuk 3:18-19', 'Psalm 16:8', 'Isaiah 12:2', 'Psalm 136:1', 'Matthew 5:9', 'Psalm 84:11', 'Zechariah 4:6', 'Romans 10:17', 'Psalm 98:4',
    'Psalm 139:23-24', 'Luke 6:38', 'Proverbs 28:13', 'Isaiah 1:18', 'Matthew 28:19-20', 'Acts 1:8', 'Psalm 119:11', 'Proverbs 2:6', 'Mark 11:24', 'James 4:8'],
  // July
  ['Galatians 5:1', 'John 8:36', 'Isaiah 61:1', '2 Corinthians 3:17', 'Psalm 34:18', '1 Timothy 2:1-2', 'Psalm 33:12', 'Proverbs 14:34', 'Micah 4:4', 'Psalm 85:10',
    'Isaiah 2:4', 'Matthew 5:44', 'Psalm 20:7', 'Ephesians 6:10-11', 'Psalm 28:7', 'Proverbs 21:31', 'Deuteronomy 20:4', 'Psalm 18:2', '2 Chronicles 7:14', '1 Chronicles 16:11',
    'Psalm 86:11', 'Isaiah 54:17', 'Romans 8:31', 'Psalm 125:2', '2 Corinthians 12:9', 'Psalm 31:24', '1 Corinthians 10:13', 'Proverbs 30:5', 'Psalm 57:7', 'Hebrews 13:5-6', 'Psalm 4:8'],
  // August
  ['Psalm 105:1', 'Proverbs 16:9', 'Isaiah 46:4', 'Psalm 71:5', 'Matthew 6:26', 'Philippians 1:6', 'Psalm 9:9-10', 'John 14:6', 'Proverbs 3:9-10', 'Psalm 37:5-6',
    'Colossians 2:6-7', 'Isaiah 44:3', 'Psalm 63:3', 'Romans 12:1', 'Psalm 46:10', 'Hebrews 4:16', '1 John 1:9', 'Psalm 103:2-3', 'Psalm 103:11-12', 'Micah 7:18-19',
    'Romans 3:23-24', 'Psalm 32:5', 'Ephesians 1:7', 'Acts 3:19', 'Psalm 86:5', 'Titus 3:4-5', 'Isaiah 55:7', 'Joel 2:13', 'Luke 15:7', 'Psalm 145:18', 'Isaiah 40:11'],
  // September
  ['Proverbs 1:7', 'Proverbs 9:10', 'James 1:22', 'Psalm 119:9', '2 Timothy 3:16-17', 'Proverbs 2:3-5', 'Proverbs 16:16', 'Psalm 119:130', 'Daniel 12:3', 'Romans 15:4',
    'Psalm 34:4', 'Isaiah 50:4', 'Proverbs 13:20', '1 Corinthians 2:9', 'Psalm 25:9', '2 Corinthians 9:6-8', 'Psalm 107:8-9', 'Proverbs 3:13-14', 'Colossians 3:16', 'Psalm 1:1-3',
    'Ecclesiastes 3:11', 'Jeremiah 17:7-8', 'Psalm 92:4', 'Isaiah 40:8', 'Psalm 119:50', 'John 15:5', 'Matthew 9:37-38', 'Psalm 36:7', 'Revelation 3:20', 'Psalm 139:9-10'],
  // October
  ['Psalm 145:3', 'Isaiah 41:13', 'John 6:35', 'Psalm 150:6', 'Psalm 146:5', 'Romans 8:1', 'Psalm 40:5', 'Proverbs 29:25', 'Hebrews 13:8', 'Psalm 138:8',
    '1 Corinthians 16:13', 'Psalm 118:6', 'Isaiah 25:1', 'Psalm 3:5', 'John 1:5', 'Ephesians 5:8', 'Psalm 18:28', 'Matthew 5:8', 'Romans 13:12', 'Psalm 27:13-14',
    'Micah 7:8', 'Proverbs 4:18', 'Psalm 119:114', 'John 12:46', 'Psalm 97:11', '1 John 1:7', '2 Corinthians 4:6', 'Psalm 36:9', 'Psalm 112:7', 'Philippians 2:14-15', '1 John 4:4'],
  // November
  ['Colossians 3:15', 'Psalm 118:1', 'Psalm 30:12', '1 Thessalonians 5:16-18', 'Psalm 69:30', 'Philippians 4:19', 'Psalm 116:12', 'James 1:17', 'Ephesians 5:20', 'Colossians 4:2',
    'Deuteronomy 8:10', 'Psalm 50:14', 'Hebrews 13:15', 'Psalm 95:2', '2 Corinthians 9:15', 'Psalm 111:1', 'Isaiah 12:4', 'Psalm 113:3', 'Romans 11:36', 'Psalm 34:3',
    'Psalm 138:2', 'Psalm 106:1', 'Revelation 4:11', '1 Chronicles 29:13', 'Psalm 118:29', 'Psalm 103:8', 'Proverbs 15:15', 'Philippians 4:11', 'Psalm 65:5', 'Isaiah 63:7'],
  // December: Advent leaning, Dec 24 Isaiah 9:6, Dec 25 Luke 2:11
  ['Isaiah 40:3', 'Isaiah 11:1', 'Isaiah 7:14', 'Micah 5:2', 'Isaiah 9:2', 'Luke 1:37', 'Luke 1:46-47', 'Luke 1:30-31', 'Matthew 1:21', 'Matthew 1:23',
    'Isaiah 35:4', 'Luke 1:78-79', 'Isaiah 60:1', 'Isaiah 52:7', 'Malachi 3:1', 'Luke 1:68', 'Luke 1:45', 'John 1:9', 'Isaiah 61:10', 'Galatians 4:4-5',
    'Titus 2:11', 'Luke 2:6-7', 'Luke 2:10', 'Isaiah 9:6', 'Luke 2:11', 'Luke 2:20', 'John 1:14', 'Matthew 2:10-11', 'Matthew 2:2', 'Psalm 90:2', 'Psalm 31:15'],
];

export const DAYS = MONTHS.flat();

// Movable days: Palm Sunday (Easter - 7), Good Friday (Easter - 2), Easter Sunday, US Thanksgiving (4th Thursday of November).
export const SPECIAL = {
  'palm-sunday': 'Zechariah 9:9',
  'good-friday': 'Isaiah 53:5',
  easter: 'Matthew 28:5-6',
  thanksgiving: 'Psalm 107:1',
};
