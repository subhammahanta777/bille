import { z } from "zod";

export const reminderRuleSchema = z.object({
  /** Days relative to the due date. -3 = three days before, 7 = a week after. */
  offsetDays: z.coerce.number().int().min(-365).max(365),
  enabled: z.boolean(),
});

export const reminderSettingsSchema = z.object({
  remindersEnabled: z.boolean(),
  rules: z.array(reminderRuleSchema).max(20),
  reminderSubjectTemplate: z.string().trim().max(300).optional().default(""),
  reminderBodyTemplate: z.string().trim().max(4000).optional().default(""),
});

export type ReminderSettingsInput = z.infer<typeof reminderSettingsSchema>;

/**
 * Shared form state for both reminder actions. Lives here, not in
 * `actions.ts`, because a `"use server"` file may only export async
 * functions — a plain object export (`emptyReminderState`) fails the build
 * with "A 'use server' file can only export async functions, found object."
 */
export interface ReminderFormState {
  status: "idle" | "error" | "success";
  message?: string;
  fieldErrors?: Record<string, string>;
}

export const emptyReminderState: ReminderFormState = { status: "idle" };
