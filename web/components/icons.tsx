import type { SVGProps } from "react";

// A solid face, a fine cut line and a lighter second plane. All three follow the control's text color.
function glyph(name: string, face: string, line = "", shade = "") {
  function VaultIcon(props: SVGProps<SVGSVGElement>) {
    return <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor"
      aria-hidden="true" focusable="false" data-vault-icon={name} {...props}>
      {shade && <path d={shade} opacity=".22" />}
      {face && <path d={face} fillRule="evenodd" />}
      {line && <path d={line} fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />}
    </svg>;
  }
  VaultIcon.displayName = name;
  return VaultIcon;
}

// Workspace marks
export const BriefcaseBusiness = glyph("Agency",
  "M2 7Q2 5 4 5H20Q22 5 22 7V10L14 12V10H10V12L2 10ZM10.8 11H13.2V14H10.8Z",
  "M8 5V3Q8 2 10 2H14Q16 2 16 3V5M3 13V18Q3 20 5 20H19Q21 20 21 18V13", "M3 12L12 15L21 12V19H3Z");
export const Building2 = glyph("Companies",
  "M3 21V6L14 2V21H10V17H7V21ZM6 8V10H8V8ZM10 7V9H12V7ZM6 12V14H8V12ZM10 11V13H12V11Z",
  "M17 8L21 10V20H17M17 13H18M17 16H18", "M15 7L21 10V20H15Z");
export const LockKeyhole = glyph("Personal",
  "M3 11Q3 8 6 8H18Q21 8 21 11V18Q21 22 17 22H7Q3 22 3 18ZM11 15.5V18H13V15.5A2.4 2.4 0 1 0 11 15.5Z",
  "M7 8V7A5 5 0 0 1 17 7V8");
export const Lock = LockKeyhole;
export const House = glyph("Overview", "M4 12L12 5L20 12V19Q20 21 18 21H14V15H10V21H6Q4 21 4 19Z", "M2 10L12 2L22 10");
export const Users = glyph("Clients",
  "M5 8A4 4 0 1 0 13 8A4 4 0 1 0 5 8M2 20V18C2 12 16 12 16 18V20Z",
  "M16 5C20 5 20 11 16 11M18 14Q22 15 22 19H19", "M14 4A4 4 0 0 1 14 12ZM16 14L21 16V19H18Z");
export const Activity = glyph("Activity", "M3 12H7V21H3ZM10 3H14V21H10ZM17 8H21V21H17Z", "", "M3 4H7V10H3ZM17 3H21V6H17Z");
export const FolderLock = glyph("Shared",
  "M2 8V5Q2 3 4 3H9L12 6H20Q22 6 22 8ZM13 15H22V20Q22 22 20 22H15Q13 22 13 20Z",
  "M3 11V18Q3 20 5 20H10M15 15V13A2.5 2.5 0 0 1 20 13V15", "M3 9H15L11 14V20H3Z");
export const LayoutGrid = glyph("Cloud", "M2 3H11V11H2ZM13 13H22V21H13ZM2 13H11V21H2Z", "M15 4H21V10H15Z");
export const LayoutDashboard = glyph("Dashboard", "M2 3H9V21H2ZM11 3H22V10H11Z", "M12 13H21V20H12Z");
export const BookOpen = glyph("Docs", "M2 4Q7 3 11 6V21Q7 18 2 19Z", "M14 6Q17 4 21 4V18Q17 18 14 20ZM16 10L18 9M16 13L18 12", "M14 6L21 4V18L14 20Z");

// Navigation and controls
export const ArrowLeft = glyph("Back", "M2 12L11 3V9H17V15H11V21ZM19 9H22V15H19Z");
export const ArrowRight = glyph("Next", "M22 12L13 3V9H7V15H13V21ZM2 9H5V15H2Z");
export const ArrowUpRight = glyph("External", "M7 4H20V17L15 12L6 21L3 18L12 9Z");
export const ChevronRight = glyph("Open", "M7 3L17 12L7 21V16L11.5 12L7 8Z");
export const ChevronsUpDown = glyph("Switch", "M5 10L12 3L19 10ZM5 14H19L12 21Z");
export const Check = glyph("Check", "M2 12L5 9L10 14L20 4L22 7L10 20Z");
export const Plus = glyph("Add", "M10 3H14V10H21V14H14V21H10V14H3V10H10Z");
export const Close = glyph("Close", "M4 6L6 4L12 10L18 4L20 6L14 12L20 18L18 20L12 14L6 20L4 18L10 12Z");
export const Search = glyph("Search", "M2 10A8 8 0 1 0 18 10A8 8 0 1 0 2 10M4.5 10A5.5 5.5 0 1 0 15.5 10A5.5 5.5 0 1 0 4.5 10M16 19L19 16L23 20L20 23Z", "", "M5 10A5 5 0 1 0 15 10A5 5 0 1 0 5 10");
export const ArrowDownAZ = glyph("Ascending", "M2 4H14V7H2ZM2 10H11V13H2ZM2 16H8V19H2ZM16 4H19V14H23L17.5 21L12 14H16Z");
export const ArrowUpAZ = glyph("Descending", "M2 5H8V8H2ZM2 11H11V14H2ZM2 17H14V20H2ZM16 20H19V10H23L17.5 3L12 10H16Z");
export const Moon = glyph("Moon", "M12 2A10 10 0 1 0 22 14Q9 16 12 2ZM18 2L19 5L22 6L19 7L18 10L17 7L14 6L17 5Z");
export const Sun = glyph("Sun", "M6 12A6 6 0 1 0 18 12A6 6 0 1 0 6 12", "M12 2V3M12 21V22M2 12H3M21 12H22M5 5L6 6M18 18L19 19M5 19L6 18M18 6L19 5");

// Records and access
export const KeyRound = glyph("Login", "M10 8A6 6 0 1 0 22 8A6 6 0 1 0 10 8M15 7A2 2 0 1 0 19 7A2 2 0 1 0 15 7M10 11L13 14L10 17H8V19H6V22H2V19Z");
export const FileText = glyph("Note", "M4 2H13V9H20V22H4ZM7 12V14H17V12ZM7 16V18H14V16Z", "", "M15 2L21 7H15Z");
export const Pencil = glyph("Edit", "M3 16L14 5L19 10L8 21L2 22ZM16 3L18 1L23 6L21 8Z");
export const Copy = glyph("Copy", "M9 2H18L22 6V17H9Z", "M6 7H3V21H16V20", "M3 7H7V19H16V21H3Z");
export const Clipboard = glyph("Clipboard", "M8 3H10V1H14V3H16V7H8ZM4 5H6V9H18V5H20V22H4ZM8 12V14H16V12ZM8 16V18H13V16Z");
export const Eye = glyph("Reveal", "M1 12Q12 -5 23 12Q12 29 1 12ZM7 12A5 5 0 1 0 17 12A5 5 0 1 0 7 12M9.5 12A2.5 2.5 0 1 0 14.5 12A2.5 2.5 0 1 0 9.5 12");
export const EyeOff = glyph("Hide", "M1 9Q12 20 23 9Q19 18 12 18Q5 18 1 9Z", "M5 14L3 17M10 17L9 21M15 17L16 21M19 14L21 17");
export const Trash2 = glyph("Delete", "M3 5H9V2H15V5H21V8H3ZM5 10H19L18 22H6ZM9 12V19H11V12ZM13 12V19H15V12Z");
export const Globe2 = glyph("Website", "M2 12A10 10 0 1 0 22 12A10 10 0 1 0 2 12M4 12A8 8 0 1 0 20 12A8 8 0 1 0 4 12", "M3 12H21M12 3Q4 12 12 21Q20 12 12 3", "M12 3A9 9 0 0 0 12 21Z");
export const Mail = glyph("Mail", "M2 5H22L12 12ZM2 8L12 15L22 8V20H2Z");
export const MailPlus = glyph("Invite", "M2 4H22L12 11ZM2 7L12 14L15 12V14H12V19H2Z", "M18 13V21M14 17H22");
export const ShieldCheck = glyph("Verified", "M12 2L21 5V11Q21 18 12 23Q3 18 3 11V5ZM6 12L11 17L18 9L16 7L11 13L8 10Z");
export const Ban = glyph("Blocked", "M2 12A10 10 0 1 0 22 12A10 10 0 1 0 2 12M5 12A7 7 0 1 0 19 12A7 7 0 1 0 5 12", "M6 6L18 18");
export const Radio = glyph("Published", "M9 12A3 3 0 1 0 15 12A3 3 0 1 0 9 12", "M7 8Q4 12 7 16M17 8Q20 12 17 16M4 5Q-1 12 4 19M20 5Q25 12 20 19");
export const Link2 = glyph("Linked", "M9 7H7A5 5 0 0 0 7 17H9V20H7A8 8 0 0 1 7 4H9ZM15 7H17A5 5 0 0 1 17 17H15V20H17A8 8 0 0 0 17 4H15ZM7 10.5H17V13.5H7Z");
export const Unlink = glyph("Unlinked", "M7 7A5 5 0 0 0 7 17H9V20H7A8 8 0 0 1 7 4ZM17 17A5 5 0 0 0 17 7H15V4H17A8 8 0 0 1 17 20Z", "M9 3L15 21");
export const CalendarDays = glyph("Calendar", "M3 5H21V10H3ZM3 12H21V22H3ZM6 14V16H8V14ZM11 14V16H13V14ZM16 14V16H18V14ZM6 18V20H8V18ZM11 18V20H13V18Z", "M7 2V6M17 2V6");
export const Fingerprint = glyph("Fingerprint", "", "M3 11A9 9 0 0 1 20 7M3 15L2 17M6 19Q7 16 7 11A5 5 0 0 1 17 11Q17 17 15 21M21 11Q21 15 20 18M12 11Q12 18 10 22");
export const Smartphone = glyph("Phone", "M5 4Q5 1 8 1H16Q19 1 19 4V20Q19 23 16 23H8Q5 23 5 20ZM7 4V17H17V4ZM10 19V21H14V19Z");
export const Share2 = glyph("Share", "M1 12A4 4 0 1 0 9 12A4 4 0 1 0 1 12M15 5A4 4 0 1 0 23 5A4 4 0 1 0 15 5M15 19A4 4 0 1 0 23 19A4 4 0 1 0 15 19", "M16 6L5 12L16 18");
export const Timer = glyph("Timer", "M3 14A9 9 0 1 0 21 14A9 9 0 1 0 3 14M5 14A7 7 0 1 0 19 14A7 7 0 1 0 5 14M9 1H15V4H9ZM12 8V14H18A6 6 0 0 0 12 8Z");
export const WifiOff = glyph("Offline", "M9 18L12 22L15 18Q12 15 9 18ZM1 8L3 10L5 9L3 7ZM8 5Q16 2 23 8L21 10Q16 6 11 8ZM5 13L7 15L10 13L8 11ZM14 10Q17 10 19 13L17 14Z", "M3 2L21 21");

// Dashboard navigation and project controls
export const Menu = glyph("Menu", "M2 4H22V7H2ZM2 11H17V14H2ZM2 18H22V21H2Z");
export const ChevronLeft = glyph("Previous", "M17 3L7 12L17 21V16L12.5 12L17 8Z");
export const ChevronDown = glyph("Expand", "M3 7L12 17L21 7H16L12 11.5L8 7Z");
export const Folder = glyph("Projects", "M2 7V5Q2 3 4 3H9L12 6H20V7ZM3 9H23L20 21H1Z", "", "M1 8H20L1 21Z");
export const Layers = glyph("Layers", "M1 7L12 1L23 7L12 13ZM1 16L12 21L23 16V19L12 24L1 19Z", "M2 12L12 17L22 12");
export const ScrollText = glyph("Audit", "M4 2H20V22L16 19L12 22L8 19L4 22ZM7 6V8H17V6ZM7 10V12H17V10ZM7 14V16H13V14Z");
export const CreditCard = glyph("Billing", "M2 8V6Q2 4 4 4H20Q22 4 22 6V8ZM2 11H22V18Q22 20 20 20H4Q2 20 2 18ZM5 15V17H11V15Z");
export const UserPlus = glyph("Add user", "M4 7A4 4 0 1 0 12 7A4 4 0 1 0 4 7M1 21V18C1 11 15 11 15 18V21Z", "M18 6V14M14 10H22");
export const UserCog = glyph("Manage users", "M3 7A4 4 0 1 0 11 7A4 4 0 1 0 3 7M1 21V18Q1 12 11 13V21ZM14 16A4 4 0 1 0 22 16A4 4 0 1 0 14 16M16.5 16A1.5 1.5 0 1 0 19.5 16A1.5 1.5 0 1 0 16.5 16", "M18 11V12M18 20V21M13 16H14M22 16H23");
export const LogOut = glyph("Sign out", "M3 2H13V5H6V19H13V22H3ZM9 10H16V6L23 12L16 18V14H9Z");
export const Gauge = glyph("Instance", "M2 18A10 10 0 1 1 22 18H19A7 7 0 1 0 5 18ZM9 16L17 9L14 19H9Z");
export const List = glyph("List", "M2 4H5V7H2ZM2 11H5V14H2ZM2 18H5V21H2ZM8 4H22V7H8ZM8 11H22V14H8ZM8 18H22V21H8Z");
export const ArrowUpDown = glyph("Sort", "M2 9L8 2L14 9H10V21H6V9ZM10 15H14V3H18V15H22L16 22Z");
export const Clock = glyph("Time", "M2 12A10 10 0 1 0 22 12A10 10 0 1 0 2 12M4.5 12A7.5 7.5 0 1 0 19.5 12A7.5 7.5 0 1 0 4.5 12", "M12 7V12L16 15");
export const RefreshCw = glyph("Refresh", "M21 2V10H13ZM3 22V14H11Z", "M4 9Q9 0 18 6M20 15Q15 24 6 18");
export const RotateCw = glyph("Rotate", "M22 2V11H13Z", "M19 7A9 9 0 1 0 20 16");
export const Undo2 = glyph("Restore", "M1 10L10 2V8Q22 7 22 22Q19 12 10 13V18Z");
export const Upload = glyph("Upload", "M4 10L12 2L20 10H14V17H10V10Z", "M3 17V21H21V17");
export const Download = glyph("Download", "M4 10H10V2H14V10H20L12 18Z", "M3 17V21H21V17");
export const Shield = glyph("Shield", "M12 2L21 5V11Q21 18 12 23Q3 18 3 11V5ZM12 5V20Q18 16 18 11V7Z");
export const CircleAlert = glyph("Alert", "M2 12A10 10 0 1 0 22 12A10 10 0 1 0 2 12M10.5 6L11 14H13L13.5 6ZM10.5 16V19H13.5V16Z");
export const CircleCheck = glyph("Success", "M2 12A10 10 0 1 0 22 12A10 10 0 1 0 2 12M5 12L10 17L19 9L17 7L10 13L7 10Z");
export const MonitorSmartphone = glyph("Devices", "M2 3H20V8H17V6H5V15H11V21H6V18H2ZM13 10H23V23H13ZM15 12V19H21V12Z");
export const Palette = glyph("Appearance", "M12 2A10 10 0 1 0 12 22C18 22 11 15 17 15Q23 15 22 10Q20 2 12 2M6 11A2 2 0 1 0 10 11A2 2 0 1 0 6 11M10 7A2 2 0 1 0 14 7A2 2 0 1 0 10 7M15 10A2 2 0 1 0 19 10A2 2 0 1 0 15 10");

// Integration destinations
export const Cloud = glyph("Cloud service", "M6 20A5 5 0 0 1 5 10A7.5 7.5 0 0 1 20 11A4.6 4.6 0 0 1 19 20Z");
export const UploadCloud = glyph("Cloud upload", "M6 18A5 5 0 0 1 5 8A7.5 7.5 0 0 1 20 9A4.6 4.6 0 0 1 19 18H16V15H19L12 7L5 15H8V18ZM10 22V14H8L12 10L16 14H14V22Z");
export const Server = glyph("Server", "M2 3H22V11H2ZM5 6V8H8V6ZM2 13H22V21H2ZM5 16V18H8V16Z");
export const Container = glyph("Container", "M1 6L15 2L23 6L9 10ZM1 8L8 12V22L1 18ZM10 12L23 8V18L10 22ZM13 13V19L15 18V12ZM18 12V18L20 17V11Z");
export const Triangle = glyph("Deploy", "M12 2L23 21H1Z");
export const Send = glyph("Send", "M1 10L23 2L15 23L11 14L19 6L9 12Z");
export const MessageSquarePlus = glyph("Message", "M2 3H22V18H10L4 23V18H2ZM7 9V12H11V15H14V12H17V9H14V6H11V9Z");
export const Workflow = glyph("Workflow", "M2 2H11V11H2ZM13 13H22V22H13Z", "M6 14V18H10M14 6H18V10");
export const Route = glyph("Route", "M2 6A4 4 0 1 0 10 6A4 4 0 1 0 2 6M14 18A4 4 0 1 0 22 18A4 4 0 1 0 14 18", "M9 6H18A3 3 0 0 1 18 12H6A3 3 0 0 0 6 18H14");
export { Close as X, Globe2 as Globe, ArrowUpRight as ExternalLink, Clipboard as ClipboardList };
export const Megaphone = glyph("Announcement", "M2 8H8L21 2V20L8 14H2ZM4 16H9L11 22H6Z");
export const AlertTriangle = glyph("Warning", "M12 1L24 22H0ZM11 9V15H13V9ZM11 17V19H13V17Z");
export const Boxes = glyph("Inventory", "M8 2H16V10H8ZM2 12H11V21H2ZM13 12H22V21H13Z");
export const GitBranch = glyph("Branch", "M2 5A3 3 0 1 0 8 5A3 3 0 1 0 2 5M2 19A3 3 0 1 0 8 19A3 3 0 1 0 2 19M15 5A3 3 0 1 0 21 5A3 3 0 1 0 15 5", "M5 6V17M18 7Q18 13 12 13H5");
export const Wallet = glyph("Wallet", "M2 6L17 2V6ZM2 8H22V12H14V18H22V22H2ZM16 14H22V16H16Z");
export { Folder as FolderGit2 };

// Public site and documentation
export const Terminal = glyph("Terminal", "M2 3H22V21H2ZM5 8L9 12L5 16L7 18L13 12L7 6ZM13 15V17H19V15Z");
export const Monitor = glyph("Desktop", "M2 3H22V17H14V20H18V22H6V20H10V17H2ZM4 5V14H20V5Z", "", "M4 5H20L4 14Z");
export const MonitorCheck = glyph("Connected", "M2 3H22V17H14V20H18V22H6V20H10V17H2ZM4 5V15H20V5Z", "M8 10L11 13L16 7");
export const History = glyph("History", "M1 3L9 11H1Z", "M5 7A9 9 0 1 1 4 16M12 7V12L16 14");
export const Info = glyph("Info", "M2 12A10 10 0 1 0 22 12A10 10 0 1 0 2 12M10.5 6V9H13.5V6ZM9 11V13H11V16H9V18H15V16H13V11Z");
export const Lightbulb = glyph("Tip", "M8 16C8 13 5 13 5 9A7 7 0 1 1 19 9C19 13 16 13 16 16ZM8 18H16V20H8ZM10 21H14V23H10Z");
export const Cookie = glyph("Cookie", "M13 2C12 6 14 9 18 8Q18 12 22 12A10 10 0 1 1 13 2M6 9H9V12H6ZM10 15H13V18H10ZM15 12H17V14H15Z");
export const MessageSquare = glyph("Message bubble", "M2 3H22V18H10L4 23V18H2ZM6 8V10H18V8ZM6 12V14H14V12Z");
export const StickyNote = glyph("Sticky note", "M3 3H21V13H13V21H3Z", "", "M15 15H21L15 21Z");
export const NotebookText = glyph("Notebook", "M5 2H21V22H5ZM10 7V9H18V7ZM10 12V14H16V12Z", "M2 7H6M2 12H6M2 17H6");
export { Terminal as TerminalSquare };

// Mac app
export const MoreHorizontal = glyph("More", "M1 12A2.5 2.5 0 1 0 6 12A2.5 2.5 0 1 0 1 12M9.5 12A2.5 2.5 0 1 0 14.5 12A2.5 2.5 0 1 0 9.5 12M18 12A2.5 2.5 0 1 0 23 12A2.5 2.5 0 1 0 18 12");
export const ArrowLeftRight = glyph("Compare", "M2 5H15V1L22 7L15 13V9H2ZM22 15H9V11L2 17L9 23V19H22Z");
export const FolderPlus = glyph("New project", "M2 7V3H9L12 6H21V7ZM2 9H21V11H12V15H9V21H2Z", "M16 13V22M11.5 17.5H20.5");
export const Settings = glyph("Settings", "M10 1H14L15 4L18 5L21 4L23 8L20 11V13L23 16L21 20L18 19L15 20L14 23H10L9 20L6 19L3 20L1 16L4 13V11L1 8L3 4L6 5L9 4ZM7.5 12A4.5 4.5 0 1 0 16.5 12A4.5 4.5 0 1 0 7.5 12");
export const Settings2 = glyph("Controls", "M6 7A4 4 0 1 0 14 7A4 4 0 1 0 6 7M11 17A4 4 0 1 0 19 17A4 4 0 1 0 11 17", "M2 7H22M2 17H22");
export const Ticket = glyph("Service token", "M2 4H22V9A3 3 0 0 0 22 15V20H2V15A3 3 0 0 0 2 9ZM14 6V9H16V6ZM14 11V13H16V11ZM14 15V18H16V15Z");
export const AppWindow = glyph("Window", "M2 3H22V21H2ZM4 9V19H20V9ZM4 5V7H6V5ZM8 5V7H10V5Z", "", "M4 9H10V19H4Z");
export const Zap = glyph("Action", "M14 1L3 14H10L9 23L21 9H14Z");
export const LogIn = glyph("Sign in", "M21 2H11V5H18V19H11V22H21ZM1 10H9V6L16 12L9 18V14H1Z");
export const CloudOff = glyph("Offline cloud", "M5 9L16 20H6A5.6 5.6 0 0 1 5 9ZM8 5A7.5 7.5 0 0 1 20 11A4.6 4.6 0 0 1 21 19Z", "M2 2L22 22");
