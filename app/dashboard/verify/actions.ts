"use server";
import { redirect } from "next/navigation";
// Retain a safe endpoint for stale clients: ID-only submissions are no longer accepted.
export async function submitVerification() { redirect("/dashboard/verify?error=files"); }
