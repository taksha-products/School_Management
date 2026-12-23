import "dotenv/config";
import bcrypt from "bcryptjs";

import { connectDB } from "../config/db";
import { User } from "../models/User";

const usage = (): void => {
  console.log(`
Usage:
  RESET_PASSWORD='NewPass1234' npm run reset-user-password -- <email>

Example:
  RESET_PASSWORD='Staff2026pass' npm run reset-user-password -- nishankulal45@gmail.com

Sets a new password for ANY user (staff, admin, parent, etc.) by email.
The password is read from the RESET_PASSWORD env var so it is not stored in shell history or code.
`);
};

const validatePassword = (password: string): string | null => {
  if (password.length < 8) {
    return "Password must be at least 8 characters";
  }
  if (password.length > 72) {
    return "Password must be at most 72 characters (bcrypt limit)";
  }
  if (!/\d/.test(password)) {
    return "Password must contain at least one number";
  }
  return null;
};

const main = async (): Promise<void> => {
  const emailArg = process.argv.slice(2).find((arg) => !arg.startsWith("--"));
  const email = emailArg?.trim().toLowerCase();
  const password = process.env.RESET_PASSWORD;

  if (!email) {
    console.error("Error: pass the user's email as an argument.\n");
    usage();
    process.exit(1);
  }

  if (!password) {
    console.error("Error: set RESET_PASSWORD in the environment.\n");
    usage();
    process.exit(1);
  }

  const passwordError = validatePassword(password);
  if (passwordError) {
    console.error(`Error: ${passwordError}`);
    process.exit(1);
  }

  await connectDB();

  const user = await User.findOne({ email }).select("name email role organizationId isActive");

  if (!user) {
    console.error(`No user found with email: ${email}`);
    process.exit(1);
  }

  user.passwordHash = await bcrypt.hash(password, 12);
  user.passwordSetAt = new Date();
  await user.save();

  console.log(`Password updated for ${user.email} (role: ${user.role}, active: ${user.isActive !== false})`);
  process.exit(0);
};

void main().catch((error: unknown) => {
  console.error("Reset failed:", error);
  process.exit(1);
});
