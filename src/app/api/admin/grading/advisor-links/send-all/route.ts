import { NextRequest, NextResponse } from "next/server";
import { getAdminClient } from "@/lib/supabase";
import { sendEmail, advisorPortalEmail } from "@/lib/email";
import { PRESENTATION_ROUND_PLURAL_LABELS, advisorPortalPath, isPresentationRoundKey } from "@/lib/constants";
import { getOrCreateAdvisorLinkToken } from "@/lib/grading-server";

// The one global "distribute links to every academic advisor" action:
// for every distinct advisor with at least one approved+staffed project in
// the given year, get-or-create their persistent portal link and email it,
// scoped to one presentation round (mid and final are requested separately).
// Resending to an advisor who already has a link is intentional (mirrors
// the single-advisor "שליחה במייל" resend button) — there's no sent-state
// to dedupe against here, unlike grading_invites.invite_sent_at.
export async function POST(request: NextRequest) {
    try {
        const body = await request.json().catch(() => ({}));
        const yearSlug: string | undefined = body?.year;
        const round = body?.round;
        if (!isPresentationRoundKey(round)) {
            return NextResponse.json({ error: "יש לבחור סבב (מצגת אמצע/סיום)" }, { status: 400 });
        }
        const createdByEmail: string | undefined = body?.created_by_email;
        if (!createdByEmail) {
            return NextResponse.json({ error: "created_by_email is required" }, { status: 400 });
        }

        const supabase = getAdminClient();
        const { data: year } = yearSlug
            ? await supabase.from("academic_years").select("id").eq("slug", yearSlug).maybeSingle()
            : await supabase.from("academic_years").select("id").eq("is_active", true).maybeSingle();
        if (!year) {
            return NextResponse.json({ error: "שנה אקדמית לא נמצאה" }, { status: 404 });
        }

        const { data: projects } = await supabase
            .from("projects")
            .select("academic_supervisor_name, academic_supervisor_email")
            .eq("academic_year_id", year.id)
            .eq("status", "approved")
            .eq("is_taken", true);

        const seen = new Set<string>();
        const advisors: { name: string; email: string }[] = [];
        for (const p of projects || []) {
            const key = p.academic_supervisor_email.toLowerCase();
            if (seen.has(key)) continue;
            seen.add(key);
            advisors.push({ name: p.academic_supervisor_name, email: p.academic_supervisor_email });
        }

        const appUrl = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";
        let sent = 0;
        const failed: { email: string; error: string }[] = [];

        for (const advisor of advisors) {
            try {
                const token = await getOrCreateAdvisorLinkToken(supabase, advisor, createdByEmail);

                if (!token) throw new Error("לא ניתן היה ליצור קישור");

                const portalLink = `${appUrl}${advisorPortalPath(token, round)}`;
                await sendEmail({
                    to: advisor.email,
                    ...advisorPortalEmail(advisor.name, portalLink, PRESENTATION_ROUND_PLURAL_LABELS[round]),
                });
                sent += 1;
            } catch (err) {
                failed.push({ email: advisor.email, error: err instanceof Error ? err.message : "שגיאה בשליחת המייל" });
            }
        }

        return NextResponse.json({ total: advisors.length, sent, failed });
    } catch (err) {
        console.error("POST /api/admin/grading/advisor-links/send-all error:", err);
        return NextResponse.json({ error: "Internal server error" }, { status: 500 });
    }
}
