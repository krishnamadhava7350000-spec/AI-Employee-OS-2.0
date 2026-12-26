import Link from "next/link";
import { PageLinks } from "@/components/workspace/page-links";
import { pageNumber } from "@/lib/data/pages";
import type { Metadata } from "next";
import { ConfirmSubmitButton } from "@/components/confirm-submit-button";
import { PageHeader } from "@/components/workspace/page-header";
import { SubmitButton } from "@/components/submit-button";
import { KnowledgeNoteForm } from "@/components/workspace/knowledge-note-form";
import {
  createTextKnowledgeAction,
  deleteKnowledgeAction,
  uploadKnowledgeAction,
} from "@/app/(workspace)/knowledge/actions";
import { canManageOrganization } from "@/lib/auth/roles";
import { requireOrganizationContext } from "@/lib/auth/session";
import { listKnowledgeDocumentsPage } from "@/lib/data/knowledge";
import { formatDate } from "@/lib/format";
import { getProviderStatus } from "@/lib/providers";

export const metadata: Metadata = { title: "Knowledge" };
export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function statusClass(status: string): string {
  if (status === "ready") return "badge badge-accent";
  if (status === "failed") return "badge badge-warn";
  return "badge";
}

export default async function KnowledgePage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const context = await requireOrganizationContext();
  const params = await searchParams;
  const page = pageNumber(params.page);
  const { rows: documents, total } = await listKnowledgeDocumentsPage(
    context.supabase, context.activeOrganization.id, page,
  );
  const canManage = canManageOrganization(context.role);
  const provider = getProviderStatus();
  const error = typeof params.error === "string" ? params.error : undefined;
  const saved = typeof params.saved === "string" ? params.saved : undefined;

  const ready = documents.filter((document) => document.status === "ready");
  const chunks = documents.reduce(
    (total, document) => total + document.chunkCount,
    0,
  );

  return (
    <>
      <PageHeader
        eyebrow="Approved knowledge"
        title="Knowledge base"
        description="Only extracted text is stored; original uploads are discarded. Retrieval is hybrid, organization-scoped and filtered by each employee's access mode."
        actions={
          <div className="flex items-center gap-2">
            <span className="badge">{ready.length} ready on this page</span>
            <span className="badge">{chunks} chunks on this page</span>
          </div>
        }
      />

      {canManage && <Link href="/knowledge/facts" className="btn btn-primary btn-sm mb-4">Review facts</Link>}
      {saved === "duplicate" && (
        <div className="notice notice-success mb-4" role="status">
          That document is already indexed. The existing copy was kept.
        </div>
      )}
      {saved === "1" && (
        <div className="notice notice-success mb-4" role="status">
          Knowledge indexed and ready for retrieval.
        </div>
      )}
      {saved === "deleted" && (
        <div className="notice notice-success mb-4" role="status">
          Document deleted. Its chunks and employee scopes were removed.
        </div>
      )}
      {error && (
        <div className="notice notice-error mb-4" role="alert">
          {error}
        </div>
      )}

      {!provider.indexingAllowed && (
        <div className="notice notice-error mb-4" role="alert">
          {provider.mode === "disabled" ? provider.detail : "Free-only mode pauses new knowledge indexing. Existing knowledge is still available for keyword search."}
        </div>
      )}

      {canManage && provider.indexingAllowed && (
        <div className="mb-3 grid gap-3 lg:grid-cols-2">
          <section className="panel">
            <div className="panel-head">
              <h2 className="text-[13.5px] font-medium">Add a knowledge note</h2>
            </div>
            <KnowledgeNoteForm saveAction={createTextKnowledgeAction} />
          </section>

          <section className="panel">
            <div className="panel-head">
              <h2 className="text-[13.5px] font-medium">Upload a document</h2>
              <span className="badge">5 MB max</span>
            </div>
            <form
              action={uploadKnowledgeAction}
              className="space-y-4 p-5"
            >
              <div>
                <label className="field-label" htmlFor="upload-title">
                  Title <span className="normal-case text-faint">(optional)</span>
                </label>
                <input
                  id="upload-title"
                  name="title"
                  className="input"
                  maxLength={160}
                  placeholder="Defaults to the file name"
                />
              </div>
              <div>
                <label className="field-label" htmlFor="file">
                  File
                </label>
                <input
                  id="file"
                  name="file"
                  type="file"
                  accept=".txt,.md,.csv,.json,.pdf"
                  className="input py-2.5 text-[12px] file:mr-3 file:rounded-full file:border-0 file:bg-raised-2 file:px-3 file:py-1.5 file:text-[11px] file:text-ink"
                  required
                />
              </div>
              <div className="rounded-lg border border-line bg-field p-3">
                <p className="font-mono text-[9.5px] uppercase tracking-[0.1em] text-faint">
                  Accepted
                </p>
                <p className="mt-1.5 text-[11px] leading-relaxed text-muted">
                  TXT, Markdown, CSV, JSON or text-based PDF. Binary files and
                  scanned image PDFs are rejected. Want to approve or reject
                  individual PDF facts first? Use{" "}
                  <Link href="/knowledge/facts" className="underline hover:text-ink">
                    PDF fact review
                  </Link>
                  .
                </p>
              </div>
              <SubmitButton
                className="btn btn-primary btn-sm w-full"
                pendingLabel="Extracting and indexing…"
              >
                Upload and index
              </SubmitButton>
            </form>
          </section>
        </div>
      )}

      <PageLinks path="/knowledge" page={page} total={total} />
      <section className="panel overflow-hidden">
        <div className="panel-head">
          <h2 className="text-[13.5px] font-medium">Documents</h2>
          <span className="badge">
            {provider.embeddingModel} · {provider.dimensions}d
          </span>
        </div>

        {page > 1 && !documents.length ? null : !documents.length ? (
          <div className="p-6">
            <p className="text-[12.5px] leading-relaxed text-muted">
              No documents yet. Add approved business facts so employees can
              ground their answers instead of guessing.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="member-table">
              <thead>
                <tr>
                  <th scope="col">Document</th>
                  <th scope="col">Status</th>
                  <th scope="col">Chunks</th>
                  <th scope="col">Model</th>
                  <th scope="col">Added</th>
                  {canManage && <th scope="col">Action</th>}
                </tr>
              </thead>
              <tbody>
                {documents.map((document) => (
                  <tr key={document.id}>
                    <td data-label="Document">
                      <span className="block text-[12.5px] font-medium">
                        {document.title}
                      </span>
                      <span className="mt-0.5 block text-[10.5px] text-faint">
                        {document.fileName ?? "Pasted text"}
                        {document.sizeBytes
                          ? ` · ${Math.ceil(document.sizeBytes / 1024)} KB`
                          : ""}
                      </span>
                      {document.errorMessage && (
                        <span className="mt-1 block text-[10.5px] text-danger">
                          {document.errorMessage}
                        </span>
                      )}
                    </td>
                    <td data-label="Status">
                      <span className={statusClass(document.status)}>
                        {document.status}
                      </span>
                    </td>
                    <td data-label="Chunks" className="text-muted">{document.chunkCount}</td>
                    <td data-label="Model" className="max-w-[180px] truncate font-mono text-[10px] text-faint">
                      {document.embeddingModel ?? "—"}
                    </td>
                    <td data-label="Added" className="whitespace-nowrap text-[11px] text-muted">
                      {formatDate(document.createdAt)}
                    </td>
                    {canManage && (
                      <td data-label="Action">
                        <form action={deleteKnowledgeAction}>
                          <input
                            type="hidden"
                            name="documentId"
                            value={document.id}
                          />
                          <ConfirmSubmitButton
                            message="Delete this document and all of its chunks?"
                            className="btn btn-ghost btn-sm text-[11px]"
                          >
                            Delete
                          </ConfirmSubmitButton>
                        </form>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <div className="notice mt-4">
        <span className="badge shrink-0">Retrieval</span>
        <span>
          Answers use cosine similarity plus keyword rank. When embeddings are
          unavailable, keyword retrieval still works over the same tenant scope.
          If a fact is missing, the prompt requires an honest “I don’t know” and
          an offer to involve a teammate.
        </span>
      </div>
    </>
  );
}
