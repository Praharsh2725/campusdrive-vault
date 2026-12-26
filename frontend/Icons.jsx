import { FileText, FileImage, FileArchive, FileCode2, FileSpreadsheet } from "lucide-react";
import { getMimeCategory } from "../lib/format.js";

export function FileTypeBadgeIcon({ mimeType, size = 18 }) {
  const category = getMimeCategory(mimeType);
  const m = String(mimeType || "").toLowerCase();

  let Icon = FileText;
  if (category === "image") Icon = FileImage;
  else if (category === "archive") Icon = FileArchive;
  else if (m === "text/csv" || m.includes("spreadsheetml")) Icon = FileSpreadsheet;
  else if (m === "application/json" || m === "text/markdown") Icon = FileCode2;

  return (
    <div className={`file-type-icon ${category}`} aria-hidden="true">
      <Icon size={size} />
    </div>
  );
}
