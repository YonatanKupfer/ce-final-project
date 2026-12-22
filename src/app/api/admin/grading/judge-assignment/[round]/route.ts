import { NextRequest, NextResponse } from "next/server";
import { getAdminClient } from "@/lib/supabase";
import { sendEmail, advisorJudgeReminderEmail } from "@/lib/email";
import { PRESENTATION_ROUND_PLURAL_LABELS, advisorPortalPath, isPresentationRoundKey } from "@/lib/constants";
import { resolveYearId, resolveTemplateId, getOrCreateAdvisorLinkToken } from "@/lib/grading-server";

interface MissingByAdvisor {
    name: string;
    email: string;
    missing: { project_id: string; project_number: number | null; title_he: string }[];
}

// Which approved+staffed projects still have no judge assigned for the
// round, grouped by academic advisor.
async function loadAssignmentStatus(supabase: ReturnType<typeof getAdminClient>, yearId: string, templateId: string) {
    const { data: projects } = await supabase
        .from("projects")
        .select("id, project_number, title_he, academic_supervisor_name, academic_supervisor_email")
        .eq("academic_year_id", yearId)
        .eq("status", "approved")
        .eq("is_taken", true)
        .order("project_number", { ascending: true });
    const projectList = projects || [];
    const projectIds = projectList.map((p) => p.id);

    const { data: judgeInvites } = projectIds.length
        ? await supabase
            .from("grading_invites")
            .select("project_id")
            .eq("rubric_template_id", templateId)
            .eq("role", "judge")
            .in("project_id", projectIds)
        : { data: [] as { project_id: string }[] };
    const withJudges = new Set((judgeInvites || []).map((i) => i.project_id));

    const byAdvisor = new Map<string, MissingByAdvisor>();
    for (const p of projectList) {
        if (withJudges.has(p.id)) continue;
        const key = p.academic_supervisor_email.trim().toLowerCase();
        const group: MissingByAdvisor = byAdvisor.get(key) ?? { name: p.academic_supervisor_name, email: p.academic_supervisor_email.trim(), missing: [] };
        group.missing.push({ project_id: p.id, project_number: p.project_number, title_he: p.title_he });
        byAdvisor.set(key, group);
    }

    return {
        total_projects: projectList.length,
        assigned_projects: projectList.filter((p) => withJudges.has(p.id)).length,
        advisors: [...byAdvisor.values()].sort((a, b) => a.name.localeCompare(b.name, "he")),
    };
}

async function resolveIds(supabase: ReturnType<typeof getAdminClient>, round: string, yearSlug: string | null) {
    if (!isPresentationRoundKey(round)) return { error: NextResponse.json({ error: "Unknown round" }, { status: 400 }) };
    const yearId = await resolveYearId(supabase, yearSlug);
    if (!yearId) return { error: NextResponse.json({ error: "שנה אקדמית לא נמצאה" }, { status: 404 }) };
    const templateId = await resolveTemplateId(supabase, round);
    if (!templateId) return { error: NextResponse.json({ error: "טופס לא נמצא" }, { status: 404 }) };
    return { round, yearId, templateId };
}

export async function GET(
    request: NextRequest,
    { params }: { params: Promise<{ round: string }> }
) {
    const { round } = await params;
    const supabase = getAdminClient();
    const ids = await resolveIds(supabase, round, request.nextUrl.searchParams.get("year"));
    if ("error" in ids) return ids.error;

    return NextResponse.json(await loadAssignmentStatus(supabase, ids.yearId, ids.templateId));
}

// Emails only the advisors who still have projects with no judge for this
// round, each listing only those projects, with their round-scoped portal
// link.
export async function POST(
    request: NextRequest,
    { params }: { params: Promise<{ round: string }> }
) {
    try {
        const { round } = await params;
        const body = await request.json().catch(() => ({}));
        const createdByEmail: string | undefined = body?.created_by_email;
        if (!createdByEmail) {
            return NextResponse.json({ error: "created_by_email is required" }, { status: 400 });
        }

        const supabase = getAdminClient();
        const ids = await resolveIds(supabase, round, body?.year ?? null);
        if ("error" in ids) return ids.error;

        const { advisors } = await loadAssignmentStatus(supabase, ids.yearId, ids.templateId);
        const appUrl = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";

        let reminded = 0;
        const failed: { email: string; error: string }[] = [];
        for (const advisor of advisors) {
            try {
                const token = await getOrCreateAdvisorLinkToken(supabase, advisor, createdByEmail);
                if (!token) throw new Error("לא ניתן היה ליצור קישור");
                await sendEmail({
                    to: advisor.email,
                    ...advisorJudgeReminderEmail(
                        advisor.name,
                        `${appUrl}${advisorPortalPath(token, ids.round)}`,
                        PRESENTATION_ROUND_PLURAL_LABELS[ids.round],
                        advisor.missing
                    ),
                });
                reminded += 1;
            } catch (err) {
                failed.push({ email: advisor.email, error: err instanceof Error ? err.message : "שגיאה בשליחת המייל" });
            }
        }

        return NextResponse.json({ reminded, failed });
    } catch (err) {
        console.error("POST /api/admin/grading/judge-assignment/[round] error:", err);
        return NextResponse.json({ error: "Internal server error" }, { status: 500 });
    }
}
