import {
  BarChart3,
  Bus,
  ClipboardCheck,
  Coins,
  LayoutDashboard,
  MapPin,
  Settings,
  UserCog,
  Users,
  Wrench,
  type LucideIcon
} from "lucide-react";

import type { AdminNavIcon } from "./adminNav";

export const adminNavIconMap: Record<AdminNavIcon, LucideIcon> = {
  LayoutDashboard,
  Users,
  ClipboardCheck,
  UserCog,
  Coins,
  Bus,
  MapPin,
  ChartBar: BarChart3,
  Tools: Wrench,
  Settings
};
