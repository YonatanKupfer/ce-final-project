"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { createSupabaseBrowserClient } from "@/lib/supabase-browser";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "sonner";
import { InviteScoreForm } from "@/components/score-fields-form";
import { useAdminYear } from "@/app/admin/year-context";
import { formatDateTime } from "@/lib/utils";
import {
    SendRoundButton,
    SendAdvisorLinksButton,
    FormPreviewButton,
    RoundReminders,
    JudgeAssignmentStatus,
} from "@/app/admin/grades/grading-actions";
import {
    GRADE_COMPONENT_DEFAULTS,
    RUBRIC_TEMPLATE_KEYS,
    RUBRIC_TEMPLATE_LABELS,
    PRESENTATION_ROUND_PLURAL_LABELS,
    RUBRIC_TEMPLATE_ROLES,
    GRADING_ROLE_LABELS,
    isBookTeamObjectivesForm,
    type GradingInvite,
    type GradingRole,
    type PresentationRoundKey,
    type RubricTemplateKey,
    type GradeComponentKey,
} from "@/lib/constants";

const DEV_ADMIN = process.env.NEXT_PUBLIC_DEV_ADMIN === "true";

interface SummaryRow {
    project_id: string;
    project_number: number | null;
    title_he: string;
    title_en: string;
    prep_report_score: number | null;
    students: string[];
    component_scores: Partial<Record<GradeComponentKey, number>>;
    complete: boolean;
    final_grade: number | null;
}

type InviteWithTemplate = GradingInvite & { rubric_template?: { key: RubricTemplateKey; label_he: string } };

// Presentation rounds default to adding a judge (the advisor's own invite
// is auto-created by the per-form send); advisor-only forms have no choice.
function defaultRoleFor(template: RubricTemplateKey): GradingRole {
    const roles = RUBRIC_TEMPLATE_ROLES[template];
    return roles.includes("judge") ? "judge" : roles[0];
}

function deliverablesLine(invite: InviteWithTemplate) {
    if (invite.status !== "submitted" || !invite.rubric_template || !isBookTeamObjectivesForm(invite.rubric_template.key)) return null;
    if (invite.deliverables_on_time) return "כל התוצרים הוגשו בזמן";
    return invite.deliverables_submitted_on
        ? `התוצרים לא הוגשו בזמן — הוגשו בתאריך ${new Date(invite.deliverables_submitted_on).toLocaleDateString("he-IL")}`
        : "התוצרים לא הוגשו בזמן (לא צוין תאריך הגשה)";
}

function inviteStatusLine(invite: InviteWithTemplate) {
    if (invite.status === "submitted" && invite.submitted_at) return `הוגש: ${formatDateTime(invite.submitted_at)}`;
    if (!invite.recipient_email) return 'הזנה ידנית ע"י הצוות';
    if (!invite.invite_sent_at) return 'טרם נשלח — יישלח עם "שליחת קישורי ציון"';
    const sent = `קישור נשלח: ${formatDateTime(invite.invite_sent_at)}`;
    return invite.last_reminder_sent_at
        ? `${sent} · תזכורת אחרונה: ${formatDateTime(invite.last_reminder_sent_at)} (${invite.reminder_count})`
        : sent;
}

export default function AdminGradesPage() {
    const { selectedYear } = useAdminYear();
    const supabase = createSupabaseBrowserClient();

    const [rows, setRows] = useState<SummaryRow[]>([]);
    const [weights, setWeights] = useState<Partial<Record<GradeComponentKey, number>>>({});
    const [loading, setLoading] = useState(true);
    const [search, setSearch] = useState("");
    const [adminEmail, setAdminEmail] = useState("");
    const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);
    // Bumped whenever links are sent so each step's submission badge refetches.
    const [roundStatusVersion, setRoundStatusVersion] = useState(0);

    useEffect(() => {
        if (DEV_ADMIN) {
            setAdminEmail("dev@local");
            return;
        }
        supabase.auth.getUser().then(({ data }) => {
            if (data.user?.email) setAdminEmail(data.user.email);
        });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // Refreshes after an edit (showSkeleton = false) keep the table on
    // screen, so focus isn't lost while typing scores row after row.
    const loadSummary = useCallback(async (showSkeleton = false) => {
        if (!selectedYear) return;
        if (showSkeleton) setLoading(true);
        try {
            const res = await fetch(`/api/admin/grading/summary?year=${selectedYear.slug}`);
            const body = await res.json();
            setRows(body.rows || []);
            setWeights(body.weights || {});
        } finally {
            setLoading(false);
        }
    }, [selectedYear]);

    useEffect(() => {
        loadSummary(true);
    }, [loadSummary]);

    const filtered = rows.filter((r) => {
        if (!search) return true;
        const s = search.toLowerCase();
        return (
            r.title_he.includes(search) ||
            r.title_en.toLowerCase().includes(s) ||
            r.students.some((n) => n.toLowerCase().includes(s))
        );
    });

    const selectedRow = rows.find((r) => r.project_id === selectedProjectId) || null;

    return (
        <div className="space-y-4">
            <div className="flex items-center justify-between flex-wrap gap-2">
                <div>
                    <h1 className="text-2xl font-bold">ציונים</h1>
                    <p className="text-sm text-muted-foreground">ניהול ציוני הפרויקטים — {selectedYear?.label_he ?? ""}</p>
                </div>
                <Link href="/admin/grades/settings">
                    <Button variant="outline">⚙️ הגדרות ציונים</Button>
                </Link>
            </div>

            <Card>
                <CardHeader>
                    <CardTitle className="text-lg">שליחת טפסים — לפי סדר</CardTitle>
                </CardHeader>
                <CardContent className="divide-y">
                    {WORKFLOW.map((step, i) =>
                        step.kind === "assign_judges" ? (
                            <WorkflowStep
                                key={`assign-${step.round}`}
                                number={i + 1}
                                title={`שיבוץ שופטים ל${PRESENTATION_ROUND_PLURAL_LABELS[step.round]}`}
                                description={ASSIGN_STEP_DESCRIPTIONS[step.round]}
                            >
                                <SendAdvisorLinksButton
                                    round={step.round}
                                    yearSlug={selectedYear?.slug ?? null}
                                    yearLabel={selectedYear?.label_he ?? ""}
                                    adminEmail={adminEmail}
                                />
                                <JudgeAssignmentStatus round={step.round} yearSlug={selectedYear?.slug ?? null} adminEmail={adminEmail} />
                                <FormPreviewButton kind="advisor_portal" round={step.round} weights={weights} />
                                <Link href={`/admin/grades/advisors?round=${step.round}${selectedYear ? `&year=${selectedYear.slug}` : ""}`}>
                                    <Button size="sm" variant="ghost">🔗 ניהול קישורים פרטני</Button>
                                </Link>
                            </WorkflowStep>
                        ) : (
                            <WorkflowStep
                                key={step.form}
                                number={i + 1}
                                title={RUBRIC_TEMPLATE_LABELS[step.form]}
                                description={STEP_DESCRIPTIONS[step.form]}
                            >
                                <SendRoundButton
                                    templateKey={step.form}
                                    yearSlug={selectedYear?.slug ?? null}
                                    adminEmail={adminEmail}
                                    onSent={() => { loadSummary(); setRoundStatusVersion((v) => v + 1); }}
                                />
                                <RoundReminders templateKey={step.form} yearSlug={selectedYear?.slug ?? null} refreshKey={roundStatusVersion} />
                                <FormPreviewButton kind={step.form} weights={weights} />
                            </WorkflowStep>
                        )
                    )}
                </CardContent>
            </Card>

            <Input
                placeholder="חיפוש לפי שם פרויקט או סטודנט..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="max-w-sm"
            />

            {loading ? (
                <Skeleton className="h-96 w-full" />
            ) : filtered.length === 0 ? (
                <Card>
                    <CardContent className="py-12 text-center text-muted-foreground">אין פרויקטים להצגה.</CardContent>
                </Card>
            ) : (
                <div className="overflow-x-auto">
                    <Table>
                        <TableHeader>
                            <TableRow>
                                <TableHead>#</TableHead>
                                <TableHead>פרויקט</TableHead>
                                <TableHead>סטודנטים</TableHead>
                                <TableHead title="ציון 0-100, נשמר ביציאה מהשדה">
                                    דו&quot;ח מכין
                                    {weights.prep_report !== undefined && (
                                        <span className="font-normal text-muted-foreground"> ({weights.prep_report}%)</span>
                                    )}
                                </TableHead>
                                <TableHead>ציון סופי</TableHead>
                                <TableHead></TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {filtered.map((row) => (
                                <TableRow key={row.project_id}>
                                    <TableCell className="font-mono">{row.project_number ?? "—"}</TableCell>
                                    <TableCell>{row.title_he}</TableCell>
                                    <TableCell className="text-sm text-muted-foreground">{row.students.join(", ") || "—"}</TableCell>
                                    <TableCell>
                                        <PrepReportScoreInput
                                            key={`${row.project_id}:${row.prep_report_score ?? ""}`}
                                            projectId={row.project_id}
                                            score={row.prep_report_score}
                                            onSaved={() => loadSummary()}
                                        />
                                    </TableCell>
                                    <TableCell>
                                        {row.final_grade !== null ? (
                                            <Badge>{row.final_grade.toFixed(1)}</Badge>
                                        ) : (
                                            <Badge variant="outline">חלקי</Badge>
                                        )}
                                    </TableCell>
                                    <TableCell>
                                        <Button
                                            size="sm"
                                            variant="outline"
                                            title="פירוט הציון, שיבוץ/הסרת שופטים, הזנת ציון ידנית ותזכורת אישית"
                                            onClick={() => setSelectedProjectId(row.project_id)}
                                        >
                                            ניהול ציון ושופטים
                                        </Button>
                                    </TableCell>
                                </TableRow>
                            ))}
                        </TableBody>
                    </Table>
                </div>
            )}

            <Dialog open={!!selectedProjectId} onOpenChange={(open) => !open && setSelectedProjectId(null)}>
                <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
                    {selectedRow && (
                        <ProjectGradeDetail row={selectedRow} adminEmail={adminEmail} weights={weights} onChanged={() => loadSummary()} />
                    )}
                </DialogContent>
            </Dialog>
        </div>
    );
}

// Inline 0-100 prep report score, saved on blur or Enter; clearing the
// field clears the score (the final grade then shows as partial).
function PrepReportScoreInput({
    projectId,
    score,
    onSaved,
}: {
    projectId: string;
    score: number | null;
    onSaved: () => void;
}) {
    const initial = score === null ? "" : String(score);
    const [value, setValue] = useState(initial);
    const [saving, setSaving] = useState(false);

    const save = async () => {
        const trimmed = value.trim();
        if (trimmed === initial) return;
        const next = trimmed === "" ? null : Number(trimmed);
        if (next !== null && (!Number.isFinite(next) || next < 0 || next > 100)) {
            toast.error("הציון חייב להיות בין 0 ל-100");
            setValue(initial);
            return;
        }
        setSaving(true);
        try {
            const res = await fetch(`/api/admin/projects/${projectId}/grading/prep-report`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ score: next }),
            });
            const body = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(body?.error);
            onSaved();
        } catch (err) {
            toast.error(err instanceof Error && err.message ? err.message : 'שגיאה בשמירת ציון דו"ח מכין');
            setValue(initial);
        } finally {
            setSaving(false);
        }
    };

    return (
        <Input
            type="number"
            inputMode="decimal"
            min={0}
            max={100}
            step="any"
            dir="ltr"
            placeholder="—"
            aria-label='ציון דו"ח מכין'
            className="w-20 h-8 text-center"
            value={value}
            disabled={saving}
            onChange={(e) => setValue(e.target.value)}
            onBlur={save}
            onKeyDown={(e) => {
                if (e.key === "Enter") e.currentTarget.blur();
                if (e.key === "Escape") setValue(initial);
            }}
        />
    );
}

// Judge assignment is requested separately right before each round's
// grading step — final-round judges usually aren't known at mid time.
const WORKFLOW: ({ kind: "assign_judges"; round: PresentationRoundKey } | { kind: "form"; form: RubricTemplateKey })[] = [
    { kind: "assign_judges", round: "mid_presentation" },
    { kind: "form", form: "mid_presentation" },
    { kind: "assign_judges", round: "final_presentation" },
    { kind: "form", form: "final_presentation" },
    { kind: "form", form: "book_team_objectives" },
];

const ASSIGN_STEP_DESCRIPTIONS: Record<PresentationRoundKey, string> = {
    mid_presentation: "לפני מצגות האמצע: כל אחראי.ת אקדמי.ת מקבל/ת מייל עם קישור אישי לשיבוץ שופטים למצגות האמצע של הפרויקטים שבאחריותו/ה. השופטים עצמם לא מקבלים מייל בשלב זה.",
    final_presentation: "לפני מצגות הסיום: אותו קישור אישי, הפעם לשיבוץ שופטים למצגות הסיום בלבד. השופטים עצמם לא מקבלים מייל בשלב זה.",
};

const STEP_DESCRIPTIONS: Record<RubricTemplateKey, string> = {
    mid_presentation: "אחרי מצגות האמצע: נשלח קישור לטופס ציון (ציון אחד, 1-100) לאחראי.ת האקדמי.ת של כל פרויקט ולכל שופט/ת ששובץ/ה. ניתן ללחוץ שוב בהמשך (למשל אחרי ששובצו שופטים נוספים) — יישלחו רק הקישורים שטרם נשלחו, ללא מיילים כפולים.",
    final_presentation: "אחרי מצגות הסיום: נשלח קישור לטופס ציון (ציון אחד, 1-100) לאחראי.ת האקדמי.ת של כל פרויקט ולכל שופט/ת ששובץ/ה. ניתן ללחוץ שוב בהמשך (למשל אחרי ששובצו שופטים נוספים) — יישלחו רק הקישורים שטרם נשלחו, ללא מיילים כפולים.",
    book_team_objectives: 'לאחראים האקדמיים בלבד: טופס נפרד לציון ספר הפרויקט, עבודת הצוות והעמידה ביעדים (כל רכיב מוצג עם משקלו בציון הסופי), כולל הצהרה שכל התוצרים הוגשו בזמן.',
};

function WorkflowStep({
    number,
    title,
    description,
    children,
}: {
    number: number;
    title: string;
    description: string;
    children: React.ReactNode;
}) {
    return (
        <div className="flex flex-col md:flex-row md:items-center gap-3 py-3 first:pt-0 last:pb-0">
            <div className="flex items-start gap-3 flex-1">
                <span className="flex items-center justify-center size-7 shrink-0 rounded-full bg-primary text-primary-foreground text-sm font-semibold">
                    {number}
                </span>
                <div className="space-y-0.5">
                    <p className="font-medium">{title}</p>
                    <p className="text-sm text-muted-foreground">{description}</p>
                </div>
            </div>
            <div className="flex items-center gap-2 flex-wrap ps-10 md:ps-0">{children}</div>
        </div>
    );
}

function ProjectGradeDetail({
    row,
    adminEmail,
    weights,
    onChanged,
}: {
    row: SummaryRow;
    adminEmail: string;
    weights: Partial<Record<GradeComponentKey, number>>;
    onChanged: () => void;
}) {
    const [invites, setInvites] = useState<InviteWithTemplate[]>([]);
    const [loadingInvites, setLoadingInvites] = useState(true);
    const [newInvite, setNewInvite] = useState<{
        template: RubricTemplateKey;
        role: GradingRole;
        name: string;
        email: string;
        note: string;
    }>({ template: "mid_presentation", role: defaultRoleFor("mid_presentation"), name: "", email: "", note: "" });
    const [creating, setCreating] = useState(false);
    const [reminding, setReminding] = useState<string | null>(null);
    const [sendingId, setSendingId] = useState<string | null>(null);
    const [editingInviteId, setEditingInviteId] = useState<string | null>(null);
    const [savingManual, setSavingManual] = useState(false);

    const loadInvites = useCallback(async () => {
        setLoadingInvites(true);
        try {
            const res = await fetch(`/api/admin/projects/${row.project_id}/grading/invites`);
            const body = await res.json();
            setInvites(body.invites || []);
        } finally {
            setLoadingInvites(false);
        }
    }, [row.project_id]);

    useEffect(() => {
        loadInvites();
    }, [loadInvites]);

    const handleCreateInvite = async () => {
        setCreating(true);
        try {
            const res = await fetch(`/api/admin/projects/${row.project_id}/grading/invites`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    rubric_template_key: newInvite.template,
                    role: newInvite.role,
                    recipient_email: newInvite.email.trim(),
                    recipient_name: newInvite.name.trim(),
                    admin_note: newInvite.note.trim(),
                    created_by_email: adminEmail,
                }),
            });
            if (!res.ok) {
                const body = await res.json().catch(() => null);
                throw new Error(body?.error);
            }
            toast.success(newInvite.email.trim() ? "נוסף/ה — טרם נשלח מייל" : "ההזמנה נוצרה");
            setNewInvite((prev) => ({ ...prev, name: "", email: "", note: "" }));
            loadInvites();
            onChanged();
        } catch (err) {
            toast.error(err instanceof Error && err.message ? err.message : "שגיאה ביצירת ההזמנה");
        } finally {
            setCreating(false);
        }
    };

    const handleRemind = async (invite: InviteWithTemplate) => {
        setReminding(invite.id);
        try {
            const res = await fetch(`/api/admin/grading/invites/${invite.id}/remind`, { method: "POST" });
            if (!res.ok) {
                const body = await res.json().catch(() => null);
                throw new Error(body?.error);
            }
            toast.success("תזכורת נשלחה");
            loadInvites();
        } catch (err) {
            toast.error(err instanceof Error && err.message ? err.message : "שגיאה בשליחת התזכורת");
        } finally {
            setReminding(null);
        }
    };

    const handleSendNow = async (invite: InviteWithTemplate) => {
        if (!confirm(`לשלוח עכשיו את הקישור לטופס ל-${invite.recipient_name || invite.recipient_email}?`)) return;
        setSendingId(invite.id);
        try {
            const res = await fetch(`/api/admin/grading/invites/${invite.id}/send`, { method: "POST" });
            if (!res.ok) {
                const body = await res.json().catch(() => null);
                throw new Error(body?.error);
            }
            toast.success("הקישור נשלח");
            loadInvites();
            onChanged();
        } catch (err) {
            toast.error(err instanceof Error && err.message ? err.message : "שגיאה בשליחת הקישור");
        } finally {
            setSendingId(null);
        }
    };

    const handleDelete = async (invite: InviteWithTemplate) => {
        const msg = invite.status === "submitted"
            ? "ההזמנה כבר הוגשה — המחיקה תמחק גם את הציון. למחוק? לא ניתן לשחזר."
            : "למחוק את ההזמנה? לא ניתן לשחזר.";
        if (!confirm(msg)) return;
        try {
            const res = await fetch(`/api/admin/grading/invites/${invite.id}`, { method: "DELETE" });
            if (!res.ok) throw new Error();
            toast.success("ההזמנה נמחקה");
            if (editingInviteId === invite.id) setEditingInviteId(null);
            loadInvites();
            onChanged();
        } catch {
            toast.error("שגיאה במחיקת ההזמנה");
        }
    };

    const handleManualSubmit = async (inviteId: string, body: Record<string, unknown>) => {
        setSavingManual(true);
        try {
            const res = await fetch(`/api/admin/grading/invites/${inviteId}`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(body),
            });
            if (!res.ok) {
                const resBody = await res.json().catch(() => null);
                throw new Error(resBody?.error);
            }
            toast.success("הציון נשמר");
            setEditingInviteId(null);
            loadInvites();
            onChanged();
        } catch (err) {
            toast.error(err instanceof Error && err.message ? err.message : "שגיאה בשמירת הציון");
        } finally {
            setSavingManual(false);
        }
    };

    return (
        <div className="space-y-5">
            <DialogHeader>
                <DialogTitle>{row.title_he}</DialogTitle>
            </DialogHeader>

            <div className="space-y-1">
                <h3 className="text-sm font-semibold text-muted-foreground">פירוט הציון</h3>
                <div className="rounded-lg border divide-y">
                    {GRADE_COMPONENT_DEFAULTS.map((c) => {
                        const score = row.component_scores[c.key];
                        return (
                            <div key={c.key} className="flex items-center justify-between px-3 py-1.5 text-sm">
                                <span>{c.label_he}</span>
                                <span className="text-muted-foreground">{score !== undefined ? score.toFixed(1) : "—"}</span>
                            </div>
                        );
                    })}
                    <div className="flex items-center justify-between px-3 py-2 text-sm font-semibold">
                        <span>ציון סופי</span>
                        <span>{row.final_grade !== null ? row.final_grade.toFixed(1) : "לא הושלם"}</span>
                    </div>
                </div>
            </div>

            <div className="space-y-2">
                <h3 className="text-sm font-semibold text-muted-foreground">הזמנות למתן ציון</h3>
                {loadingInvites ? (
                    <Skeleton className="h-24 w-full" />
                ) : invites.length === 0 ? (
                    <p className="text-sm text-muted-foreground">אין הזמנות עדיין.</p>
                ) : (
                    <div className="space-y-2">
                        {invites.map((invite) => (
                            <div key={invite.id} className="border rounded-lg p-3 space-y-2">
                                <div className="flex items-center justify-between flex-wrap gap-2">
                                    <div className="text-sm">
                                        <span className="font-medium">
                                            {invite.rubric_template ? RUBRIC_TEMPLATE_LABELS[invite.rubric_template.key] : ""}
                                        </span>
                                        {" · "}
                                        <span>{GRADING_ROLE_LABELS[invite.role]}</span>
                                        {invite.recipient_name && <span className="text-muted-foreground"> · {invite.recipient_name}</span>}
                                        {invite.recipient_email && (
                                            <span className="text-muted-foreground" dir="ltr"> · {invite.recipient_email}</span>
                                        )}
                                    </div>
                                    <Badge variant={invite.status === "submitted" ? "default" : "outline"}>
                                        {invite.status === "submitted" ? "הוגש" : "ממתין"}
                                    </Badge>
                                </div>
                                <p className="text-xs text-muted-foreground">{inviteStatusLine(invite)}</p>
                                {deliverablesLine(invite) && (
                                    <p className="text-sm">{deliverablesLine(invite)}</p>
                                )}
                                {invite.comments && (
                                    <div className="text-sm bg-muted/50 rounded-md px-3 py-2">
                                        <span className="font-medium">הערות: </span>
                                        <span className="whitespace-pre-wrap">{invite.comments}</span>
                                    </div>
                                )}
                                <div className="flex items-center gap-2 flex-wrap">
                                    <Button
                                        size="sm"
                                        variant="outline"
                                        onClick={() => setEditingInviteId(editingInviteId === invite.id ? null : invite.id)}
                                    >
                                        {invite.status === "submitted" ? "עריכת ציון" : "הזנת ציון ידנית"}
                                    </Button>
                                    {invite.status === "pending" && invite.recipient_email && !invite.invite_sent_at && (
                                        <Button
                                            size="sm"
                                            variant="ghost"
                                            disabled={sendingId === invite.id}
                                            onClick={() => handleSendNow(invite)}
                                        >
                                            {sendingId === invite.id ? "שולח..." : "שליחת קישור עכשיו"}
                                        </Button>
                                    )}
                                    {invite.status === "pending" && invite.recipient_email && invite.invite_sent_at && (
                                        <Button
                                            size="sm"
                                            variant="ghost"
                                            disabled={reminding === invite.id}
                                            onClick={() => handleRemind(invite)}
                                        >
                                            {reminding === invite.id ? "שולח..." : "תזכורת"}
                                        </Button>
                                    )}
                                    <Button size="sm" variant="ghost" onClick={() => handleDelete(invite)}>
                                        מחיקה
                                    </Button>
                                </div>
                                {editingInviteId === invite.id && (
                                    <div className="pt-2 border-t">
                                        {invite.rubric_template && (
                                            <InviteScoreForm
                                                templateKey={invite.rubric_template.key}
                                                invite={invite}
                                                weights={weights}
                                                onSubmit={(body) => handleManualSubmit(invite.id, body)}
                                                submitting={savingManual}
                                                submitLabel="שמירת ציון"
                                            />
                                        )}
                                    </div>
                                )}
                            </div>
                        ))}
                    </div>
                )}
            </div>

            <div className="space-y-2 border-t pt-4">
                <h3 className="text-sm font-semibold text-muted-foreground">הוספת שופט/ת או הזמנה</h3>
                <div className="grid grid-cols-2 gap-2">
                    <div>
                        <Label>טופס</Label>
                        <Select
                            value={newInvite.template}
                            onValueChange={(v) =>
                                setNewInvite((prev) => ({
                                    ...prev,
                                    template: v as RubricTemplateKey,
                                    role: defaultRoleFor(v as RubricTemplateKey),
                                }))
                            }
                        >
                            <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                            <SelectContent>
                                {RUBRIC_TEMPLATE_KEYS.map((k) => (
                                    <SelectItem key={k} value={k}>{RUBRIC_TEMPLATE_LABELS[k]}</SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    </div>
                    <div>
                        <Label>תפקיד</Label>
                        <Select
                            value={newInvite.role}
                            onValueChange={(v) => setNewInvite((prev) => ({ ...prev, role: v as GradingRole }))}
                        >
                            <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                            <SelectContent>
                                {RUBRIC_TEMPLATE_ROLES[newInvite.template].map((r) => (
                                    <SelectItem key={r} value={r}>{GRADING_ROLE_LABELS[r]}</SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    </div>
                </div>
                <Input
                    placeholder="שם (לא חובה)"
                    value={newInvite.name}
                    onChange={(e) => setNewInvite((prev) => ({ ...prev, name: e.target.value }))}
                />
                <Input
                    placeholder='אימייל (ריק = הזנה ידנית ע"י הצוות)'
                    value={newInvite.email}
                    onChange={(e) => setNewInvite((prev) => ({ ...prev, email: e.target.value }))}
                    dir="ltr"
                />
                <Button onClick={handleCreateInvite} disabled={creating} className="w-full">
                    {creating ? "מוסיף..." : newInvite.email.trim() ? "הוספה (ללא שליחת מייל)" : "יצירת הזמנה להזנה ידנית"}
                </Button>
                <p className="text-xs text-muted-foreground">
                    לא נשלח מייל בעת ההוספה. הקישור יישלח יחד עם &quot;שליחת קישורי ציון&quot; של הטופס, או מיד בכפתור &quot;שליחת קישור עכשיו&quot;.
                </p>
            </div>
        </div>
    );
}
