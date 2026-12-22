import { NextRequest, NextResponse } from "next/server";
import { getAdminClient } from "@/lib/supabase";
import { sendEmail, advisorPortalEmail } from "@/lib/email";
import { PRESENTATION_ROUND_PLURAL_LABELS, advisorPortalPath, isPresentationRoundKey } from "@/lib/constants";

// Convenience resend button — emails the advisor their own portal link,
// scoped to one presentation round.
// No DB state to track here (unlike grading_invites.invite_sent_at); it's
// fine to send this as many times as the admin likes.
export async function POST(
    request: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) {
    try {
        const { id } = await params;
        const body = await request.json().catch(() => ({}));
        const round = body?.round;
        if (!isPresentationRoundKey(round)) {
            return NextResponse.json({ error: "יש לבחור סבב (מצגת אמצע/סיום)" }, { status: 400 });
        }
        const supabase = getAdminClient();

        const { data: link } = await supabase
            .from("advisor_links")
            .select("*")
            .eq("id", id)
            .single();
        if (!link) {
            return NextResponse.json({ error: "Link not found" }, { status: 404 });
        }

        const appUrl = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";
        const portalLink = `${appUrl}${advisorPortalPath(link.token, round)}`;

        await sendEmail({
            to: link.academic_supervisor_email,
            ...advisorPortalEmail(link.academic_supervisor_name, portalLink, PRESENTATION_ROUND_PLURAL_LABELS[round]),
        });

        return NextResponse.json({ success: true });
    } catch (err) {
        console.error("POST /api/admin/grading/advisor-links/[id]/send error:", err);
        return NextResponse.json({ error: "Internal server error" }, { status: 500 });
    }
}
