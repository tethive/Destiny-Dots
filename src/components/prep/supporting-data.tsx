import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

/**
 * The table or passage a question depends on.
 *
 * `supportingData` is also where the question bank keeps its own tags (role,
 * company, level), so this renders only the shapes a candidate needs to see and
 * ignores everything else. Dumping the raw object would show students our
 * internal tagging and tell them which company a question was filed under.
 */
type Supporting = {
  title?: unknown;
  headers?: unknown;
  rows?: unknown;
  passage?: unknown;
};

const isStringList = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === "string");
const isCellRows = (v: unknown): v is (string | number)[][] =>
  Array.isArray(v) && v.length > 0 && v.every((row) => Array.isArray(row) && row.every((c) => typeof c === "string" || typeof c === "number"));

export function SupportingData({ data }: { data: unknown }) {
  if (!data || typeof data !== "object" || Array.isArray(data)) return null;
  const d = data as Supporting;

  const passage = typeof d.passage === "string" && d.passage.trim() ? d.passage : null;
  const headers = isStringList(d.headers) ? d.headers : null;
  const rows = isCellRows(d.rows) ? d.rows : null;
  const title = typeof d.title === "string" && d.title.trim() ? d.title : null;

  if (!passage && !(headers && rows)) return null;

  return (
    <div className="mt-4 overflow-hidden rounded-xl border bg-muted/20">
      {title && <p className="border-b px-4 py-2.5 text-sm font-medium">{title}</p>}

      {passage && <p className="px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap">{passage}</p>}

      {headers && rows && (
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                {headers.map((h, i) => (
                  <TableHead key={i} className={i === 0 ? "pl-4" : i === headers.length - 1 ? "pr-4 text-right" : "text-right"}>
                    {h}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row, r) => (
                <TableRow key={r}>
                  {row.map((cell, c) => (
                    <TableCell
                      key={c}
                      className={
                        c === 0
                          ? "pl-4 font-medium"
                          : `tabular-nums text-right${c === row.length - 1 ? " pr-4" : ""}`
                      }
                    >
                      {cell}
                    </TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}
