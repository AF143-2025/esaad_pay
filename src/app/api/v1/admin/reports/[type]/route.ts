import { apiRoute, jsonData } from "@/lib/http/api";
import { AppError } from "@/lib/errors";
import { prisma } from "@/database/client";
import { requireAdmin } from "@/modules/auth/session.service";
import { recordAudit } from "@/modules/audit/audit.service";
import { getReport, REPORT_TYPES, reportQuerySchema, toCsv, type ReportType } from "@/modules/reports/report.service";

/** GET /api/v1/admin/reports/:type?from=&to=&currency=&format=csv */
export const GET = apiRoute<{ type: string }>(async (req, { params, context }) => {
  if (!(REPORT_TYPES as readonly string[]).includes(params.type)) throw new AppError("NOT_FOUND", "Unknown report");
  const csv = req.nextUrl.searchParams.get("format") === "csv";
  const auth = await requireAdmin(req, csv ? ["reports.read", "reports.export"] : "reports.read");
  const { format: _format, ...rest } = Object.fromEntries(req.nextUrl.searchParams.entries());
  const query = reportQuerySchema.parse(rest);
  const report = await getReport(params.type as ReportType, query);
  if (!csv) return jsonData(report);
  await recordAudit(prisma, { actorType: "ADMIN", actorId: auth.admin.id, actorLabel: auth.admin.email, action: "report.exported", entityType: "Report", entityId: params.type, metadata: query, context });
  return new Response(toCsv(report.columns, report.rows), {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="esaad-pay-${params.type}-${new Date().toISOString().slice(0, 10)}.csv"`,
      "cache-control": "private, no-store",
    },
  });
});
