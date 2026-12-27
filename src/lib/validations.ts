import { z } from "zod/v4";
import { TRACK_IDS, GRADE_COMPONENT_KEYS, RUBRIC_TEMPLATE_KEYS, PRESENTATION_ROUND_KEYS } from "@/lib/constants";

export const projectFormSchema = z.object({
    title_he: z.string().min(1, "שדה חובה"),
    title_en: z.string().min(1, "Required field"),
    track: z.enum(TRACK_IDS),
    recommended_track: z.enum([...TRACK_IDS, ""]),
    supervisors_name: z.string().min(1, "שדה חובה"),
    supervisors_email: z.string().email("כתובת אימייל לא תקינה"),
    academic_supervisor_name: z.string().min(1, "שדה חובה"),
    academic_supervisor_email: z.string().email("כתובת אימייל לא תקינה"),
    abstract: z.string().min(10, "נא להזין תקציר מפורט"),
    objective: z.string().min(10, "נא להזין מטרה מפורטת"),
    scope: z.string().min(10, "נא להזין תכולה מפורטת"),
    relevant_required_course_1: z.string(),
    relevant_required_course_2: z.string(),
    prereq_course_1: z.string(),
    prereq_course_2: z.string(),
    references_text: z.string().min(1, "שדה חובה"),
    ai_complexity_justification: z.string(),
});

export type ProjectFormData = z.infer<typeof projectFormSchema>;

export const registrationFormSchema = z.object({
    project_id: z.string().min(1, "נא לבחור פרויקט"),
    student1_name: z.string().min(1, "שדה חובה"),
    student1_id: z.string().min(1, "שדה חובה"),
    student1_email: z.string().email("כתובת אימייל לא תקינה"),
    has_partner: z.boolean(),
    student2_name: z.string(),
    student2_id: z.string(),
    student2_email: z.string(),
    is_ce_student: z.boolean().refine((val) => val === true, "נדרש אישור"),
}).superRefine((data, ctx) => {
    // Student 2 fields are required only when the project is done in a pair.
    if (!data.has_partner) return;
    if (!data.student2_name.trim()) {
        ctx.addIssue({ code: "custom", path: ["student2_name"], message: "שדה חובה" });
    }
    if (!data.student2_id.trim()) {
        ctx.addIssue({ code: "custom", path: ["student2_id"], message: "שדה חובה" });
    }
    if (!z.string().email().safeParse(data.student2_email.trim()).success) {
        ctx.addIssue({ code: "custom", path: ["student2_email"], message: "כתובת אימייל לא תקינה" });
    }
});

export type RegistrationFormData = z.infer<typeof registrationFormSchema>;

export const shareProjectSchema = z.object({
    recipients: z.array(z.object({
        email: z.string().email("כתובת אימייל לא תקינה"),
        name: z.string(),
    })).min(1, "יש להוסיף לפחות נמען אחד"),
    admin_note: z.string(),
    created_by_email: z.string().min(1),
});

export const shareCommentSchema = z.object({
    author_name: z.string().min(1, "נא להזין שם"),
    comment_text: z.string().min(1, "נא להזין תגובה"),
});

// recipient_email is optional: an empty value means the admin will enter
// the score directly (manual entry) instead of emailing a token link.
export const gradingInviteCreateSchema = z.object({
    rubric_template_key: z.enum(RUBRIC_TEMPLATE_KEYS),
    role: z.enum(["judge", "academic_advisor"]),
    recipient_email: z.union([z.string().email("כתובת אימייל לא תקינה"), z.literal("")]),
    recipient_name: z.string(),
    admin_note: z.string(),
    created_by_email: z.string().min(1),
});

const score1to100 = z.number().min(1, "הציון חייב להיות בין 1 ל-100").max(100, "הציון חייב להיות בין 1 ל-100");
const gradingComments = z.string().max(5000, "ההערות ארוכות מדי").optional();

// Holistic 1-100 score — used by every presentation-round form (judges
// and the academic advisor alike, on either round).
export const judgeScoreSubmitSchema = z.object({
    score: score1to100,
    comments: gradingComments,
});

// The academic advisor's book_team_objectives form: the three
// non-presentation components plus the advisor's own "deliverables
// submitted on time" declaration.
export const bookTeamObjectivesSubmitSchema = z.object({
    teamwork: score1to100,
    project_book: score1to100,
    objectives: score1to100,
    deliverables_on_time: z.boolean(),
    deliverables_submitted_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "תאריך לא תקין").nullable().optional(),
    comments: gradingComments,
});

// Advisor-portal judge assignment. role is always 'judge' and
// created_by_email is derived server-side from the advisor_links token,
// so this is intentionally narrower than gradingInviteCreateSchema.
export const advisorJudgeAssignSchema = z.object({
    rubric_template_key: z.enum(PRESENTATION_ROUND_KEYS),
    recipient_name: z.string().min(1, "שדה חובה"),
    recipient_email: z.string().email("כתובת אימייל לא תקינה"),
});

// Staff-entered prep report score; null clears it.
export const prepReportScoreSchema = z.object({
    score: z.number().min(0, "הציון חייב להיות בין 0 ל-100").max(100, "הציון חייב להיות בין 0 ל-100").nullable(),
});

export const advisorLinkCreateSchema = z.object({
    academic_supervisor_email: z.string().email("כתובת אימייל לא תקינה"),
    academic_supervisor_name: z.string().min(1, "שדה חובה"),
    created_by_email: z.string().min(1),
});

export const gradeWeightsUpdateSchema = z.object({
    weights: z.array(z.object({
        key: z.enum(GRADE_COMPONENT_KEYS),
        weight_percent: z.number().min(0).max(100),
    })).length(GRADE_COMPONENT_KEYS.length, "יש להזין משקל לכל המרכיבים"),
}).refine(
    (data) => Math.abs(data.weights.reduce((sum, w) => sum + w.weight_percent, 0) - 100) < 0.01,
    { message: "סכום המשקלים חייב להיות 100%", path: ["weights"] }
);

