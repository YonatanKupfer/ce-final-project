import { NextRequest, NextResponse } from "next/server";
import { getAdminClient } from "@/lib/supabase";
import { prepReportScoreSchema } from "@/lib/validations";

// Sets (or clears, with score: null) a project's 0-100 prep report score.
export async function PATCH(
    request: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) {
    const { id } = await params;
    const body = await request.json().catch(() => ({}));
    const parsed = prepReportScoreSchema.safeParse(body);
    if (!parsed.success) {
        return NextResponse.json({ error: parsed.error.issues[0]?.message || "נתונים לא תקינים" }, { status: 400 });
    }
    const { score } = parsed.data;

    const supabase = getAdminClient();
    const { data, error } = await supabase
        .from("projects")
        .update({
            prep_report_score: score,
            prep_report_marked_at: score === null ? null : new Date().toISOString(),
        })
        .eq("id", id)
        .select("id, prep_report_score, prep_report_marked_at")
        .single();

    if (error) {
        return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({ success: true, project: data });
}
