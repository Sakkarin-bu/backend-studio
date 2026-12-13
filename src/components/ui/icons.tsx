import * as React from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  Add01Icon,
  AlertCircleIcon,
  ArrowDown01Icon,
  ArrowRight01Icon,
  ArrowUp01Icon,
  ArrowUpDownIcon,
  ArrowUpRight01Icon,
  BracesIcon,
  Bug01Icon,
  Camera01Icon,
  Cancel01Icon,
  CancelCircleIcon,
  CheckmarkCircle01Icon,
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CircleSlashIcon,
  Clock03Icon,
  Copy01Icon,
  Database01Icon,
  DatabaseBackupIcon,
  Delete02Icon,
  DocumentCodeIcon,
  Download01Icon,
  Edit02Icon,
  EraserIcon,
  EyeOffIcon,
  FileCodeIcon,
  GitBranchIcon,
  GlobeIcon,
  HistoryIcon,
  InformationCircleIcon,
  KeyRoundIcon,
  Layers01Icon,
  LayoutGridIcon,
  Link01Icon,
  ListTreeIcon,
  ListViewIcon,
  Loading01Icon,
  LockIcon,
  LogInIcon,
  LogOutIcon,
  MagicWand01Icon,
  MailSend01Icon,
  Maximize02Icon,
  MonitorIcon,
  Moon02Icon,
  MoreHorizontalIcon,
  NetworkIcon,
  Package03Icon,
  PackageCheckIcon,
  PanelLeftCloseIcon,
  PanelLeftOpenIcon,
  PlayCircleIcon,
  PlayIcon,
  RadioIcon,
  Redo02Icon,
  RefreshCwIcon,
  RotateCcwIcon,
  SaveIcon,
  ScrollTextIcon,
  Search01Icon,
  Settings02Icon,
  Shield01Icon,
  ShieldAlertIcon,
  ShieldCheckIcon,
  ShieldUserIcon,
  SparklesIcon,
  SproutIcon,
  SmartphoneIcon,
  SquareTerminalIcon,
  Sun01Icon,
  Table01Icon,
  Tick01Icon,
  TriangleAlertIcon,
  Undo02Icon,
  Unlink01Icon,
  UnfoldMoreIcon,
  UserCircleIcon,
  UserMultiple02Icon,
  WorkflowIcon,
} from "@hugeicons/core-free-icons";

export interface IconProps {
  className?: string;
  size?: number | string;
  strokeWidth?: number | string;
  color?: string;
  style?: React.CSSProperties;
}

export type IconComponent = React.ComponentType<IconProps>;
export type LucideIcon = IconComponent;

type HugeIconData = React.ComponentProps<typeof HugeiconsIcon>["icon"];

function createIcon(icon: HugeIconData): IconComponent {
  return function HugeIcon({ className, size, strokeWidth, color, style }: IconProps) {
    const numericStroke =
      typeof strokeWidth === "string" ? Number(strokeWidth) || undefined : strokeWidth;
    return (
      <HugeiconsIcon
        icon={icon}
        size={typeof size === "string" ? Number(size) || undefined : size}
        strokeWidth={numericStroke ?? 1.75}
        color={color}
        className={className}
        style={style}
      />
    );
  };
}

export const AlertTriangle = createIcon(TriangleAlertIcon);
export const TriangleAlert = createIcon(TriangleAlertIcon);
export const ArrowDown = createIcon(ArrowDown01Icon);
export const ArrowRight = createIcon(ArrowRight01Icon);
export const ArrowUp = createIcon(ArrowUp01Icon);
export const ArrowUpDown = createIcon(ArrowUpDownIcon);
export const ArrowUpRight = createIcon(ArrowUpRight01Icon);
export const Boxes = createIcon(Package03Icon);
export const Braces = createIcon(BracesIcon);
export const Bug = createIcon(Bug01Icon);
export const Camera = createIcon(Camera01Icon);
export const Check = createIcon(Tick01Icon);
export const CheckCircle2 = createIcon(CheckmarkCircle01Icon);
export const ChevronDown = createIcon(ChevronDownIcon);
export const ChevronLeft = createIcon(ChevronLeftIcon);
export const ChevronRight = createIcon(ChevronRightIcon);
export const ChevronsUpDown = createIcon(UnfoldMoreIcon);
export const CircleAlert = createIcon(AlertCircleIcon);
export const CirclePlay = createIcon(PlayCircleIcon);
export const CircleSlash = createIcon(CircleSlashIcon);
export const Clock3 = createIcon(Clock03Icon);
export const Copy = createIcon(Copy01Icon);
export const Database = createIcon(Database01Icon);
export const DatabaseBackup = createIcon(DatabaseBackupIcon);
export const Download = createIcon(Download01Icon);
export const Eraser = createIcon(EraserIcon);
export const EyeOff = createIcon(EyeOffIcon);
export const FileCode2 = createIcon(FileCodeIcon);
export const FileJson2 = createIcon(DocumentCodeIcon);
export const GitBranch = createIcon(GitBranchIcon);
export const Globe = createIcon(GlobeIcon);
export const History = createIcon(HistoryIcon);
export const Info = createIcon(InformationCircleIcon);
export const KeyRound = createIcon(KeyRoundIcon);
export const Layers = createIcon(Layers01Icon);
export const LayoutGrid = createIcon(LayoutGridIcon);
export const Link2 = createIcon(Link01Icon);
export const ListTree = createIcon(ListTreeIcon);
export const Loader2 = createIcon(Loading01Icon);
export const Lock = createIcon(LockIcon);
export const LogIn = createIcon(LogInIcon);
export const LogOut = createIcon(LogOutIcon);
export const Maximize2 = createIcon(Maximize02Icon);
export const Monitor = createIcon(MonitorIcon);
export const Moon = createIcon(Moon02Icon);
export const MoreHorizontal = createIcon(MoreHorizontalIcon);
export const Network = createIcon(NetworkIcon);
export const PackageCheck = createIcon(PackageCheckIcon);
export const PanelLeftClose = createIcon(PanelLeftCloseIcon);
export const PanelLeftOpen = createIcon(PanelLeftOpenIcon);
export const Pencil = createIcon(Edit02Icon);
export const Play = createIcon(PlayIcon);
export const PlayCircle = createIcon(PlayCircleIcon);
export const Plus = createIcon(Add01Icon);
export const Radio = createIcon(RadioIcon);
export const Redo2 = createIcon(Redo02Icon);
export const RefreshCw = createIcon(RefreshCwIcon);
export const RotateCcw = createIcon(RotateCcwIcon);
export const Rows3 = createIcon(ListViewIcon);
export const Save = createIcon(SaveIcon);
export const ScrollText = createIcon(ScrollTextIcon);
export const Search = createIcon(Search01Icon);
export const Send = createIcon(MailSend01Icon);
export const Settings2 = createIcon(Settings02Icon);
export const ShieldAlert = createIcon(ShieldAlertIcon);
export const ShieldCheck = createIcon(ShieldCheckIcon);
export const ShieldHalf = createIcon(Shield01Icon);
export const ShieldQuestion = createIcon(ShieldUserIcon);
export const Sparkles = createIcon(SparklesIcon);
export const Sprout = createIcon(SproutIcon);
export const Sun = createIcon(Sun01Icon);
export const Table2 = createIcon(Table01Icon);
export const Smartphone = createIcon(SmartphoneIcon);
export const TerminalSquare = createIcon(SquareTerminalIcon);
export const Trash2 = createIcon(Delete02Icon);
export const Undo2 = createIcon(Undo02Icon);
export const Unlink = createIcon(Unlink01Icon);
export const UserRound = createIcon(UserCircleIcon);
export const Users = createIcon(UserMultiple02Icon);
export const Wand2 = createIcon(MagicWand01Icon);
export const Workflow = createIcon(WorkflowIcon);
export const X = createIcon(Cancel01Icon);
export const XCircle = createIcon(CancelCircleIcon);
