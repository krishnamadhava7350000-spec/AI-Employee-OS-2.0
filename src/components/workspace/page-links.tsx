import Link from "next/link";
import { PAGE_SIZE } from "@/lib/data/pages";

export function PageLinks({ path, page, total, query = "" }: {
  path: string; page: number; total: number; query?: string;
}) {
  const last = Math.max(1, Math.ceil(total / PAGE_SIZE));
  if (page === 1 && last === 1) return null;
  const href = (target: number) => path + "?page=" + target + query;
  return (
    <nav aria-label="Results pages" className="my-4 flex flex-wrap items-center gap-3 text-sm">
      {page > 1 && <Link href={href(Math.min(page - 1, last))} className="btn btn-ghost btn-sm">Previous</Link>}
      <span>{page > last ? "No results on this page" : `Page ${page} of ${last} · ${total} results`}</span>
      {page < last && <Link href={href(page + 1)} className="btn btn-ghost btn-sm">Next</Link>}
    </nav>
  );
}
