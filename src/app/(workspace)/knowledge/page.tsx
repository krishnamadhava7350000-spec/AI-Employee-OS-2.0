import type { Metadata } from "next";
import { ConfirmSubmitButton } from "@/components/confirm-submit-button";
import { PageHeader } from "@/components/workspace/page-header";
import { SubmitButton } from "@/components/submit-button";
import {
  createTextKnowledgeAction,
  deleteKnowledgeAction,
  uploadKnowledgeAction,
} from "@/app/(workspace)/knowledge/actions";
import { canManageOrganization } from "@/lib/auth/roles";
import { requireOrganizationContext } from "@/lib/auth/session";
import { listKnowledgeDocuments } from "@/lib/data/knowledge";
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
  const [documents, params] = await Promise.all([
    listKnowledgeDocuments(
      context.supabase,
      context.activeOrganization.id,
    ),
    searchParams,
  ]);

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
            <span className="badge">{ready.length} ready</span>
            <span className="badge">{chunks} chunks</span>
          </div>
        }
      />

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

      {provider.mode === "disabled" && (
        <div className="notice notice-error mb-4" role="alert">
          No embedding provider is configured. Uploads cannot be indexed until
          an Experiential Labs key is added.
        </div>
      )}

      {canManage && (
        <div className="mb-3 grid gap-3 lg:grid-cols-2">
          <section className="panel">
            <div className="panel-head">
              <h2 className="text-[13.5px] font-medium">Paste text</h2>
              <span className="badge">Fastest</span>
            </div>
            <form action={createTextKnowledgeAction} className="space-y-4 p-5">
              <div>
                <label className="field-label" htmlFor="text-title">
                  Title
                </label>
                <input
                  id="text-title"
                  name="title"
                  className="input"
                  minLength={2}
                  maxLength={160}
                  required
                />
              </div>
              <div>
                <label className="field-label" htmlFor="text-content">
                  Content
                </label>
                <textarea
                  id="text-content"
                  name="content"
                  className="input min-h-[190px] resize-y"
                  minLength={20}
                  maxLength={500000}
                  placeholder="Paste policies, FAQs, service details or scripts…"
                  required
                />
              </div>
              <div className="flex items-center justify-between gap-3">
                <p className="text-[10.5px] leading-relaxed text-faint">
                  Normalized, chunked and embedded on save.
                </p>
                <SubmitButton
                  className="btn btn-primary btn-sm shrink-0"
                  pendingLabel="Indexing…"
                >
                  Add knowledge
                </SubmitButton>
              </div>
            </form>
          </section>

          <section className="panel">
            <div className="panel-head">
              <h2 className="text-[13.5px] font-medium">Upload a document</h2>
              <span className="badge">5 MB max</span>
            </div>
            <form
              action={uploadKnowledgeAction}
              encType="multipart/form-data"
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
              <div className="rounded-lg border border-line bg-[#0a0c0e] p-3">
                <p className="font-mono text-[9.5px] uppercase tracking-[0.1em] text-faint">
                  Accepted
                </p>
                <p className="mt-1.5 text-[11px] leading-relaxed text-muted">
                  TXT, Markdown, CSV, JSON or text-based PDF. Binary files and
                  scanned image PDFs are rejected.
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

      <section className="panel overflow-hidden">
        <div className="panel-head">
          <h2 className="text-[13.5px] font-medium">Documents</h2>
          <span className="badge">
            {provider.embeddingModel} · {provider.dimensions}d
          </span>
        </div>

        {documents.length === 0 ? (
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
                    <td>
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
                    <td>
                      <span className={statusClass(document.status)}>
                        {document.status}
                      </span>
                    </td>
                    <td className="text-muted">{document.chunkCount}</td>
                    <td className="max-w-[180px] truncate font-mono text-[10px] text-faint">
                      {document.embeddingModel ?? "—"}
                    </td>
                    <td className="whitespace-nowrap text-[11px] text-muted">
                      {formatDate(document.createdAt)}
                    </td>
                    {canManage && (
                      <td>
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
