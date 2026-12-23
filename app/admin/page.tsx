import type { Metadata } from "next";
import { Admin } from "@/components/Admin";
import "./admin.css";

export const metadata: Metadata = { title: "DenBoard settings" };

export default function Page() {
  return <Admin />;
}
