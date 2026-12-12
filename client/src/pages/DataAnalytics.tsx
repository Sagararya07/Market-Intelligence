import { useState, useEffect } from "react";
import { api } from "../lib/api";
import { Download, File as FileIcon, CheckSquare, Square, Archive, FileSpreadsheet, Loader2, Check, Filter, Phone, Database } from "lucide-react";
import JSZip from "jszip";

const PHONE_REGIONS = [
  { value: "+91", label: "India (+91)", slug: "India", short: "India" },
  { value: "+1", label: "United States / Canada (+1)", slug: "US_CA", short: "US / CA" },
  { value: "+44", label: "United Kingdom (+44)", slug: "UK", short: "UK" },
  { value: "+61", label: "Australia (+61)", slug: "Australia", short: "Australia" },
  { value: "+971", label: "UAE (+971)", slug: "UAE", short: "UAE" },
  { value: "+65", label: "Singapore (+65)", slug: "Singapore", short: "Singapore" },
];

const KNOWN_PHONE_PREFIXES = PHONE_REGIONS.map(r => r.value);

const ExpandableText = ({ text, className = "max-w-[250px]", isLink = false }: { text: string, className?: string, isLink?: boolean }) => {
  const [isExpanded, setIsExpanded] = useState(false);
  
  if (!text || text === "-") return <span>-</span>;
  
  if (isLink) {
    return (
      <div 
        onMouseEnter={() => setIsExpanded(true)}
        onMouseLeave={() => setIsExpanded(false)}
      >
        <a href={text} target="_blank" rel="noopener noreferrer" className={`text-theme-blue hover:underline inline-block ${isExpanded ? "whitespace-normal break-all min-w-[200px]" : `truncate ${className}`}`} title={text}>{text}</a>
      </div>
    );
  }
  
  return (
    <div 
      onClick={() => setIsExpanded(!isExpanded)}
      className={`cursor-pointer transition-all duration-200 ${isExpanded ? "whitespace-normal break-words min-w-[200px]" : `truncate ${className}`}`}
      title={isExpanded ? "Click to collapse" : "Click to expand"}
    >
      {text}
    </div>
  );
};

export default function DataAnalytics() {
  const [files, setFiles] = useState<any[]>([]);
  const [selectedFileId, setSelectedFileId] = useState<string>("");
  const [selectedFileIds, setSelectedFileIds] = useState<string[]>([]);
  const [filterDate, setFilterDate] = useState<string>("");
  const [filterPhonePrefix, setFilterPhonePrefix] = useState<string>("");
  const [customPhoneQuery, setCustomPhoneQuery] = useState<string>("");
  const [results, setResults] = useState<any[]>([]);
  const [allResults, setAllResults] = useState<any[]>([]);
  const [isLoadingResults, setIsLoadingResults] = useState(false);
  const [expandedColumns, setExpandedColumns] = useState({ company: false, decisionMaker: false });

  // Batch download state
  const [isExporting, setIsExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState({ current: 0, total: 0, text: "" });

  const fetchFiles = async () => {
    try {
      const [data, allData] = await Promise.all([
        api<any>("/imports/files"),
        api<any>("/imports/results").catch(() => ({ results: [] }))
      ]);
      const fetchedFiles = data.files || [];
      setFiles(fetchedFiles);
      setAllResults(allData.results || []);
      if (fetchedFiles.length > 0) {
        setSelectedFileId(fetchedFiles[0].id);
        // Default select all files for batch download flexibility
        setSelectedFileIds(fetchedFiles.map((f: any) => f.id));
      }
    } catch (e) {
      console.error("Failed to fetch files", e);
    }
  };

  useEffect(() => {
    fetchFiles();
  }, []);

  const fetchResults = async (jobId: string) => {
    if (!jobId) return;
    try {
      setIsLoadingResults(true);
      const data = await api<any>(`/imports/file/${encodeURIComponent(jobId)}`);
      setResults(data.results || []);
    } catch (e) {
      console.error("Failed to fetch results", e);
    } finally {
      setIsLoadingResults(false);
    }
  };

  useEffect(() => {
    if (selectedFileId) {
      fetchResults(selectedFileId);
    }
  }, [selectedFileId]);

  const filteredFiles = files.filter(f => !filterDate || new Date(f.date).toISOString().split('T')[0] === filterDate);

  const toggleSelectFile = (id: string, e: React.MouseEvent | React.ChangeEvent) => {
    e.stopPropagation();
    setSelectedFileIds(prev => 
      prev.includes(id) ? prev.filter(item => item !== id) : [...prev, id]
    );
  };

  const handleSelectAll = () => {
    const filteredIds = filteredFiles.map(f => f.id);
    const allFilteredSelected = filteredIds.every(id => selectedFileIds.includes(id));

    if (allFilteredSelected) {
      // Unselect filtered files
      setSelectedFileIds(prev => prev.filter(id => !filteredIds.includes(id)));
    } else {
      // Select all filtered files
      const newSelected = new Set([...selectedFileIds, ...filteredIds]);
      setSelectedFileIds(Array.from(newSelected));
    }
  };

  const selectedFileObj = files.find(f => f.id === selectedFileId);
  const selectedFileName = selectedFileObj ? selectedFileObj.name : "";

  const getPhoneCandidates = (r: any): string[] => {
    const rawList = Array.isArray(r.allPhones) ? r.allPhones : [];
    return [...rawList, r.cxoPhone, r.companyContact]
      .map(v => String(v || "").trim().replace(/^'+/, ""))
      .filter(v => {
        if (!v || v === "-") return false;
        const lower = v.toLowerCase();
        if (lower === "not provided" || lower === "n/a") return false;
        const digits = v.replace(/\D/g, "");
        if (!digits || digits === "15550000000") return false;
        return true;
      });
  };

  const phoneStartsWithPrefix = (phone: string, prefix: string): boolean => {
    const cleaned = phone.replace(/[\s()-]/g, "");
    return phone.startsWith(prefix) || cleaned.startsWith(prefix);
  };

  const getMatchingPhoneKey = (r: any, prefix: string): string | null => {
    const candidates = getPhoneCandidates(r);
    if (prefix === "__none__") {
      return candidates.length === 0 ? "__none__" : null;
    }
    if (prefix === "__other__") {
      const other = candidates.find(phone => !KNOWN_PHONE_PREFIXES.some(kp => phoneStartsWithPrefix(phone, kp)));
      return other ? other.replace(/\D/g, "") : null;
    }
    for (const phone of candidates) {
      if (phoneStartsWithPrefix(phone, prefix)) {
        return phone.replace(/\D/g, "");
      }
    }
    return null;
  };

  const matchesPhoneFilter = (r: any): boolean => {
    if (!filterPhonePrefix) return true;
    const candidates = getPhoneCandidates(r);
    if (filterPhonePrefix === "__none__") return candidates.length === 0;
    if (candidates.length === 0) return false;

    if (filterPhonePrefix === "__other__") {
      return !candidates.some(phone =>
        KNOWN_PHONE_PREFIXES.some(prefix => phoneStartsWithPrefix(phone, prefix))
      );
    }

    if (filterPhonePrefix === "__custom__") {
      const q = customPhoneQuery.trim().toLowerCase();
      if (!q) return true;
      const qCompact = q.replace(/[\s()-]/g, "");
      return candidates.some(phone => {
        const lower = phone.toLowerCase();
        const compact = lower.replace(/[\s()-]/g, "");
        return lower.includes(q) || compact.includes(qCompact);
      });
    }

    return candidates.some(phone => phoneStartsWithPrefix(phone, filterPhonePrefix));
  };

  const getPhoneFilterSlug = (): string => {
    if (!filterPhonePrefix) return "";
    if (filterPhonePrefix === "__other__") return "Other_Regions_";
    if (filterPhonePrefix === "__none__") return "No_Phone_";
    if (filterPhonePrefix === "__custom__") {
      const clean = customPhoneQuery.trim().replace(/[^a-zA-Z0-9+]/g, "");
      return clean ? `Phone_${clean}_` : "";
    }
    const found = PHONE_REGIONS.find(p => p.value === filterPhonePrefix);
    return found ? `${found.slug}_` : "";
  };

  // Compute project-wide combined analytics summary
  const totalCsvRows = files.reduce((sum, f) => sum + (Number(f.count) || 0), 0);
  const groupedSheetKeys = new Set<string>();
  for (const r of allResults) {
    const locParts = (r.location || "United States").split(",");
    const country = locParts[locParts.length - 1].trim();
    const indParts = (r.industries || "Technology").split(",");
    const industry = indParts[0].trim();
    groupedSheetKeys.add(`${country} — ${industry}`);
  }

  const regionBreakdown = PHONE_REGIONS.map(region => {
    const seen = new Set<string>();
    let totalMatches = 0;
    for (const r of allResults) {
      const key = getMatchingPhoneKey(r, region.value);
      if (key) {
        totalMatches++;
        seen.add(key);
      }
    }
    return {
      ...region,
      total: totalMatches,
      unique: seen.size,
      duplicates: totalMatches - seen.size,
    };
  });

  const otherSeen = new Set<string>();
  let otherTotal = 0;
  let noPhoneCount = 0;
  const allSeenPhones = new Set<string>();
  let recordsWithPhone = 0;

  for (const r of allResults) {
    const candidates = getPhoneCandidates(r);
    if (candidates.length === 0) {
      noPhoneCount++;
    } else {
      recordsWithPhone++;
      allSeenPhones.add(candidates[0].replace(/\D/g, ""));
    }
    const otherKey = getMatchingPhoneKey(r, "__other__");
    if (otherKey) {
      otherTotal++;
      otherSeen.add(otherKey);
    }
  }

  const duplicatePhoneRecords = recordsWithPhone - allSeenPhones.size;
  const mergedOnImport = Math.max(0, totalCsvRows - allResults.length);

  const getActivePhoneDedupeKey = (r: any): string | null => {
    if (!filterPhonePrefix || filterPhonePrefix === "__none__") return null;
    if (filterPhonePrefix === "__custom__") {
      const candidates = getPhoneCandidates(r);
      const q = customPhoneQuery.trim().toLowerCase();
      if (!q) return candidates.length > 0 ? candidates[0].replace(/\D/g, "") : null;
      const qCompact = q.replace(/[\s()-]/g, "");
      const matched = candidates.find(phone => {
        const lower = phone.toLowerCase();
        const compact = lower.replace(/[\s()-]/g, "");
        return lower.includes(q) || compact.includes(qCompact);
      });
      return matched ? matched.replace(/\D/g, "") : null;
    }
    return getMatchingPhoneKey(r, filterPhonePrefix);
  };

  const dedupeByPhone = (rows: any[], seen: Set<string> = new Set()): any[] => {
    if (!filterPhonePrefix || filterPhonePrefix === "__none__") return rows;
    return rows.filter(r => {
      const key = getActivePhoneDedupeKey(r);
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  };

  const rawFilteredResults = results.filter(matchesPhoneFilter);
  const filteredResults = dedupeByPhone(rawFilteredResults);

  // Helper function to build CSV content
  const buildCsvContent = (rows: any[], includeSourceCol: boolean = false, defaultSource: string = "") => {
    const headers = [
      ...(includeSourceCol ? ["Source File"] : []),
      "Enriched Date", "Company Name", "Industries", "Location", "Requirement", "Estimated Budget", "Date Declared", "Source Link", "Company Social Media Links", 
      "Company Website", "Company Contact", "Number of Employees", "Revenue", "Founder Name",
      "CXO's Name", "CXO Email", "CXO Phone", "CXO Social Media", "CXO Other",
      "Eligible (Yes/No)"
    ];
    const formattedRows = rows.map(r => [
      ...(includeSourceCol ? [r._sourceFileName || defaultSource || ""] : []),
      r.enrichedDate, r.companyName, r.industries, r.location, r.requirement, r.budget, r.requirementDate, r.requirementSource, r.companySocialMedia,
      r.companyWebsite, r.companyContact, r.employees, r.revenue, r.founderName,
      r.cxoName, r.cxoEmail, r.cxoPhone, r.cxoSocialMedia, r.cxoOther,
      r.eligible
    ]);
    const escapeCsv = (str: any) => `"${String(str || "").replace(/"/g, '""')}"`;
    return "\uFEFF" + [headers.map(escapeCsv).join(","), ...formattedRows.map(row => row.map(escapeCsv).join(","))].join("\n");
  };

  // Download currently viewed CSV
  const downloadSingleCSV = () => {
    if (filteredResults.length === 0) {
      alert("No records match the selected phone filter in this file.");
      return;
    }
    const csvContent = buildCsvContent(filteredResults, false, selectedFileName);
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    const regionSlug = getPhoneFilterSlug();
    const uniqueSuffix = filterPhonePrefix && filterPhonePrefix !== "__none__" ? "unique_" : "";
    link.download = `Lumora_${regionSlug}${uniqueSuffix}${selectedFileName.replace(/[^a-zA-Z0-9]/g, "_")}.csv`;
    link.click();
  };

  // Download selected files combined into a single CSV
  const downloadCombinedCSV = async () => {
    if (selectedFileIds.length === 0) return;
    try {
      setIsExporting(true);
      setExportProgress({ current: 0, total: selectedFileIds.length, text: "Preparing records..." });

      let combinedRows: any[] = [];
      const seenPhones = new Set<string>();
      let rawMatchCount = 0;
      const targetFiles = files.filter(f => selectedFileIds.includes(f.id));

      for (let i = 0; i < targetFiles.length; i++) {
        const file = targetFiles[i];
        setExportProgress({ current: i + 1, total: targetFiles.length, text: `Fetching data from ${file.name}...` });
        
        let fileResults = [];
        if (file.id === selectedFileId && results.length > 0) {
          fileResults = results;
        } else {
          const res = await api<any>(`/imports/file/${encodeURIComponent(file.id)}`);
          fileResults = res.results || [];
        }

        const matchedRows = fileResults.filter(matchesPhoneFilter);
        rawMatchCount += matchedRows.length;
        const uniqueRows = dedupeByPhone(matchedRows, seenPhones);
        const rowsWithSource = uniqueRows.map(r => ({ ...r, _sourceFileName: file.name }));
        combinedRows = combinedRows.concat(rowsWithSource);
      }

      if (combinedRows.length === 0) {
        alert("No records matched the selected phone filter across the selected files.");
        return;
      }

      const dupesRemoved = rawMatchCount - combinedRows.length;
      setExportProgress({
        current: targetFiles.length,
        total: targetFiles.length,
        text: `Generating combined CSV (${combinedRows.length} unique records${dupesRemoved > 0 ? `, ${dupesRemoved} duplicates removed` : ""})...`
      });

      const csvContent = buildCsvContent(combinedRows, true);
      const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      const dateStr = new Date().toISOString().split('T')[0];
      const regionSlug = getPhoneFilterSlug();
      const uniqueSuffix = filterPhonePrefix && filterPhonePrefix !== "__none__" ? "unique_" : "";
      link.download = `Lumora_Combined_${regionSlug}${uniqueSuffix}${targetFiles.length}_files_${dateStr}.csv`;
      link.click();
    } catch (e) {
      console.error("Combined export error", e);
      alert("Failed to export combined files. Please try again.");
    } finally {
      setIsExporting(false);
    }
  };

  // Download selected files as a ZIP containing individual CSVs
  const downloadZipArchive = async () => {
    if (selectedFileIds.length === 0) return;
    try {
      setIsExporting(true);
      setExportProgress({ current: 0, total: selectedFileIds.length, text: "Initializing ZIP archive..." });

      const zip = new JSZip();
      const seenPhones = new Set<string>();
      const targetFiles = files.filter(f => selectedFileIds.includes(f.id));
      const usedNames: Record<string, number> = {};
      let addedFilesCount = 0;

      for (let i = 0; i < targetFiles.length; i++) {
        const file = targetFiles[i];
        setExportProgress({ current: i + 1, total: targetFiles.length, text: `Scanning ${file.name}...` });

        let fileResults = [];
        if (file.id === selectedFileId && results.length > 0) {
          fileResults = results;
        } else {
          const res = await api<any>(`/imports/file/${encodeURIComponent(file.id)}`);
          fileResults = res.results || [];
        }

        const matchedRows = dedupeByPhone(fileResults.filter(matchesPhoneFilter), seenPhones);
        if (filterPhonePrefix && matchedRows.length === 0) {
          continue;
        }

        const csvContent = buildCsvContent(matchedRows, false, file.name);
        
        // Ensure unique file names in ZIP
        let cleanName = file.name.endsWith(".csv") ? file.name : `${file.name}.csv`;
        if (usedNames[cleanName]) {
          usedNames[cleanName]++;
          cleanName = cleanName.replace(/\.csv$/, `_${usedNames[cleanName]}.csv`);
        } else {
          usedNames[cleanName] = 1;
        }

        zip.file(cleanName, csvContent);
        addedFilesCount++;
      }

      if (addedFilesCount === 0) {
        alert("No records matched the selected phone filter across the selected files.");
        return;
      }

      setExportProgress({ current: targetFiles.length, total: targetFiles.length, text: `Compressing ZIP file (${addedFilesCount} files)...` });

      const zipBlob = await zip.generateAsync({ type: "blob" });
      const link = document.createElement("a");
      link.href = URL.createObjectURL(zipBlob);
      const dateStr = new Date().toISOString().split('T')[0];
      const regionSlug = getPhoneFilterSlug();
      link.download = `Lumora_Files_Archive_${regionSlug}${addedFilesCount}_files_${dateStr}.zip`;
      link.click();
    } catch (e) {
      console.error("ZIP export error", e);
      alert("Failed to create ZIP archive. Please try again.");
    } finally {
      setIsExporting(false);
    }
  };

  const isAllFilteredSelected = filteredFiles.length > 0 && filteredFiles.every(f => selectedFileIds.includes(f.id));
  const selectedCount = selectedFileIds.length;

  return (
    <>
      {/* Export Loading Overlay */}
      {isExporting && (
        <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs z-50 flex items-center justify-center p-4 animate-fade-in">
          <div className="bg-white rounded-2xl p-6 max-w-sm w-full shadow-2xl border border-slate-100 text-center">
            <Loader2 className="w-10 h-10 text-theme-blue animate-spin mx-auto mb-4" />
            <h3 className="text-lg font-bold text-slate-900 mb-1">Exporting Selected Files</h3>
            <p className="text-sm text-slate-500 mb-4">{exportProgress.text}</p>
            <div className="w-full bg-slate-100 rounded-full h-2 overflow-hidden mb-2">
              <div 
                className="bg-gradient-to-r from-theme-peach to-theme-blue h-full transition-all duration-300"
                style={{ width: `${exportProgress.total ? (exportProgress.current / exportProgress.total) * 100 : 0}%` }}
              ></div>
            </div>
            <div className="text-xs text-slate-400 font-medium">
              {exportProgress.current} of {exportProgress.total} files processed
            </div>
          </div>
        </div>
      )}

      <div className="mb-6">
        <h1 className="text-2xl font-bold text-slate-900">Data Analytics</h1>
        <p className="text-sm text-slate-500 mt-1">
          Explore analytics, manage uploads, and batch download intelligence exports.
        </p>
      </div>

      {/* Project Data Analytics Summary */}
      {allResults.length > 0 && (
        <div className="mb-8 bg-white border border-slate-200 rounded-xl shadow-sm p-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-5">
            <div>
              <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                <Database className="w-5 h-5 text-theme-blue" /> Combined Data Analytics
              </h2>
              <p className="text-sm text-slate-500 mt-0.5">
                Totals across all uploaded CSV files combined, duplicate counts, and phone region breakdown. Click any region to filter &amp; download below.
              </p>
            </div>
            {filterPhonePrefix && (
              <button
                onClick={() => {
                  setFilterPhonePrefix("");
                  setCustomPhoneQuery("");
                }}
                className="text-xs font-medium text-theme-blue hover:underline self-start sm:self-center cursor-pointer"
              >
                Show All Regions
              </button>
            )}
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-4">
              <div className="text-xs font-semibold text-slate-500 uppercase tracking-wide">Uploaded CSV Files</div>
              <div className="text-2xl font-bold text-slate-900 mt-1">{files.length}</div>
              <div className="text-xs text-slate-500 mt-1">{totalCsvRows.toLocaleString()} total CSV rows</div>
            </div>
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-4">
              <div className="text-xs font-semibold text-slate-500 uppercase tracking-wide">Combined Records</div>
              <div className="text-2xl font-bold text-slate-900 mt-1">{allResults.length.toLocaleString()}</div>
              <div className="text-xs text-slate-500 mt-1">{groupedSheetKeys.size} grouped sheets</div>
            </div>
            <div className="bg-amber-50/70 border border-amber-200/80 rounded-xl p-4">
              <div className="text-xs font-semibold text-amber-700 uppercase tracking-wide">Duplicates Detected</div>
              <div className="text-2xl font-bold text-amber-900 mt-1">{(mergedOnImport + duplicatePhoneRecords).toLocaleString()}</div>
              <div className="text-xs text-amber-700/90 mt-1">
                {mergedOnImport.toLocaleString()} merged · {duplicatePhoneRecords.toLocaleString()} repeated phones
              </div>
            </div>
            <div className="bg-emerald-50/70 border border-emerald-200/80 rounded-xl p-4">
              <div className="text-xs font-semibold text-emerald-700 uppercase tracking-wide">Unique Phone Records</div>
              <div className="text-2xl font-bold text-emerald-900 mt-1">{allSeenPhones.size.toLocaleString()}</div>
              <div className="text-xs text-emerald-700/90 mt-1">{noPhoneCount.toLocaleString()} records without phone</div>
            </div>
          </div>

          <div className="text-xs font-semibold text-slate-500 uppercase tracking-wide mb-3">
            Records by Phone Region (click to filter)
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
            {[
              ...regionBreakdown,
              { value: "__other__", label: "Other Regions", slug: "Other_Regions", short: "Other", total: otherTotal, unique: otherSeen.size, duplicates: otherTotal - otherSeen.size },
              { value: "__none__", label: "No Phone", slug: "No_Phone", short: "No Phone", total: noPhoneCount, unique: noPhoneCount, duplicates: 0 },
            ].map(region => {
              const isActive = filterPhonePrefix === region.value;
              const pct = allResults.length ? Math.round((region.unique / allResults.length) * 100) : 0;
              return (
                <button
                  key={region.value}
                  type="button"
                  onClick={() => {
                    const next = isActive ? "" : region.value;
                    setFilterPhonePrefix(next);
                    if (next !== "__custom__") setCustomPhoneQuery("");
                  }}
                  className={`text-left p-3 rounded-xl border transition-all cursor-pointer ${
                    isActive
                      ? "border-theme-blue bg-theme-blue/10 shadow-xs"
                      : "border-slate-200 bg-white hover:border-theme-blue/50 hover:bg-slate-50"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <span className="text-xs font-semibold text-slate-700 truncate">{region.short}</span>
                    <span className="text-[11px] font-medium text-slate-400">{pct}%</span>
                  </div>
                  <div className="text-lg font-bold text-slate-900">{region.unique.toLocaleString()}</div>
                  <div className="text-[11px] text-slate-500 mt-0.5">
                    {region.value === "__none__"
                      ? "no phone number"
                      : `${region.total.toLocaleString()} total${region.duplicates > 0 ? ` · ${region.duplicates} dupes` : ""}`}
                  </div>
                  <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden mt-2">
                    <div
                      className={`h-full rounded-full ${isActive ? "bg-theme-blue" : "bg-gradient-to-r from-theme-peach to-theme-blue"}`}
                      style={{ width: `${Math.min(100, pct)}%` }}
                    />
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Global Multi-file Filter & Download Controls */}
      {selectedCount > 0 && (
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3 bg-white border border-slate-200 px-4 py-3 rounded-xl shadow-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-slate-600 px-3 py-1.5 bg-slate-50 rounded-lg border border-slate-200">
              {selectedCount} file{selectedCount > 1 ? 's' : ''} selected
            </span>
            <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5">
              <Phone className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <select
                value={filterPhonePrefix}
                onChange={(e) => {
                  setFilterPhonePrefix(e.target.value);
                  if (e.target.value !== "__custom__") setCustomPhoneQuery("");
                }}
                className="text-xs text-slate-700 bg-transparent outline-none cursor-pointer pr-1"
                title="Filter exported records by phone country code or number"
              >
                <option value="">All Regions</option>
                {PHONE_REGIONS.map(r => (
                  <option key={r.value} value={r.value}>{r.label}</option>
                ))}
                <option value="__other__">Other Regions</option>
                <option value="__none__">No Phone</option>
                <option value="__custom__">Custom Phone / Prefix...</option>
              </select>
              {filterPhonePrefix === "__custom__" && (
                <input
                  type="text"
                  value={customPhoneQuery}
                  onChange={(e) => setCustomPhoneQuery(e.target.value)}
                  placeholder="e.g. +49 or 9876"
                  className="text-xs border-l border-slate-200 pl-2 w-28 outline-none text-slate-700 bg-transparent"
                />
              )}
              {filterPhonePrefix && (
                <button
                  onClick={() => {
                    setFilterPhonePrefix("");
                    setCustomPhoneQuery("");
                  }}
                  className="text-[11px] text-slate-400 hover:text-slate-700 pl-1 border-l border-slate-200 cursor-pointer"
                  title="Clear phone filter"
                >
                  Clear
                </button>
              )}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={downloadCombinedCSV}
              disabled={isExporting}
              className="bg-gradient-to-r from-theme-peach to-theme-blue hover:opacity-95 text-slate-900 font-medium text-xs px-3.5 py-2 rounded-lg transition-all shadow-2xs flex items-center gap-1.5 cursor-pointer"
              title="Merge all matching records from selected files into one CSV"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" /> Combined CSV
            </button>
            <button
              onClick={downloadZipArchive}
              disabled={isExporting}
              className="bg-white hover:bg-slate-100 text-slate-700 font-medium text-xs px-3.5 py-2 rounded-lg border border-slate-200 transition-all shadow-2xs flex items-center gap-1.5 cursor-pointer"
              title="Download separate CSV files with matching records in a ZIP archive"
            >
              <Archive className="w-3.5 h-3.5 text-theme-blue" /> Download ZIP
            </button>
          </div>
        </div>
      )}

      <div className="flex gap-6 items-start">
        {/* Sidebar for Files */}
        <div className="w-72 bg-white border border-slate-200 rounded-xl shadow-sm p-4 sticky top-6 flex flex-col">
          <div className="flex items-center justify-between mb-3 pb-3 border-b border-slate-100">
            <h2 className="font-bold text-slate-900 flex items-center gap-2 text-base">
              <FileIcon className="w-5 h-5 text-theme-blue" /> Uploaded Files
            </h2>
            <span className="text-xs bg-slate-100 text-slate-600 px-2 py-0.5 rounded-full font-semibold">
              {files.length}
            </span>
          </div>

          {/* Date Filter */}
          <div className="mb-3">
            <label className="block text-xs font-semibold text-slate-500 mb-1 flex items-center gap-1">
              <Filter className="w-3 h-3 text-slate-400" /> Filter by Upload Date
            </label>
            <input 
              type="date"
              className="w-full text-xs border-slate-200 rounded-lg p-2 bg-slate-50 text-slate-700 focus:ring-theme-blue focus:border-theme-blue"
              value={filterDate}
              onChange={(e) => setFilterDate(e.target.value)}
            />
            {filterDate && (
              <button 
                onClick={() => setFilterDate("")}
                className="text-xs text-theme-blue mt-1 hover:underline block"
              >
                Clear date filter
              </button>
            )}
          </div>

          {/* Select All Toggle */}
          {files.length > 0 && (
            <div className="flex items-center justify-between mb-3 px-1 py-1.5 bg-slate-50 border border-slate-100 rounded-lg text-xs">
              <button 
                onClick={handleSelectAll}
                className="flex items-center gap-2 text-slate-700 hover:text-theme-blue font-medium cursor-pointer"
              >
                {isAllFilteredSelected ? (
                  <CheckSquare className="w-4 h-4 text-theme-blue fill-theme-blue/10" />
                ) : (
                  <Square className="w-4 h-4 text-slate-400" />
                )}
                <span>{isAllFilteredSelected ? "Deselect All" : "Select All"}</span>
              </button>
              <span className="text-slate-400 text-[11px]">
                {selectedCount} of {files.length}
              </span>
            </div>
          )}

          {/* File Cards List */}
          {files.length === 0 ? (
            <div className="text-sm text-slate-500 p-2">No files uploaded yet.</div>
          ) : (
            <div className="space-y-2 max-h-[500px] overflow-y-auto pr-1">
              {filteredFiles.length === 0 ? (
                <div className="text-xs text-slate-500 italic p-2">No files match the selected date.</div>
              ) : (
                filteredFiles.map(f => {
                  const isChecked = selectedFileIds.includes(f.id);
                  const isViewed = selectedFileId === f.id;

                  return (
                    <div
                      key={f.id}
                      onClick={() => setSelectedFileId(f.id)}
                      className={`group relative p-3 rounded-lg text-xs transition-all border cursor-pointer flex gap-2.5 items-start ${
                        isViewed 
                          ? 'border-theme-blue bg-theme-blue/5 text-slate-900 shadow-2xs' 
                          : 'border-slate-100 hover:border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      {/* Checkbox for batch selection */}
                      <div 
                        onClick={(e) => toggleSelectFile(f.id, e)}
                        className="pt-0.5 cursor-pointer hover:scale-110 transition-transform"
                        title={isChecked ? "Deselect file" : "Select file for download"}
                      >
                        {isChecked ? (
                          <CheckSquare className="w-4 h-4 text-theme-blue" />
                        ) : (
                          <Square className="w-4 h-4 text-slate-300 group-hover:text-slate-400" />
                        )}
                      </div>

                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-1 mb-1">
                          <span className={`truncate font-medium text-xs ${isViewed ? 'text-theme-blue font-semibold' : 'text-slate-800'}`} title={f.name}>
                            {f.name}
                          </span>
                          {isViewed && (
                            <span className="text-[10px] bg-theme-blue/10 text-theme-blue px-1.5 py-0.2 rounded font-semibold shrink-0">
                              Viewing
                            </span>
                          )}
                        </div>

                        <div className="flex justify-between items-center text-[11px] text-slate-400">
                          <span>{f.count} rows</span>
                          <span>{new Date(f.date).toLocaleDateString()}</span>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}

          {/* Quick Batch Export Panel in Sidebar Footer */}
          {selectedCount > 0 && (
            <div className="mt-4 pt-3 border-t border-slate-100 space-y-2">
              <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                Batch Download ({selectedCount})
              </div>
              <button
                onClick={downloadCombinedCSV}
                disabled={isExporting}
                className="w-full bg-slate-900 hover:bg-slate-800 text-white font-medium text-xs py-2 px-3 rounded-lg transition-colors flex items-center justify-center gap-2 cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-theme-peach" />
                Combined CSV
              </button>
              <button
                onClick={downloadZipArchive}
                disabled={isExporting}
                className="w-full bg-slate-100 hover:bg-slate-200 text-slate-700 font-medium text-xs py-2 px-3 rounded-lg transition-colors flex items-center justify-center gap-2 cursor-pointer"
              >
                <Archive className="w-3.5 h-3.5 text-theme-blue" />
                Download ZIP
              </button>
            </div>
          )}
        </div>

        {/* Main Content area */}
        <div className="flex-1 min-w-0">
          {isLoadingResults && (
            <div className="bg-white rounded-xl p-12 text-center shadow-sm border border-slate-200 flex flex-col items-center justify-center">
              <div className="w-12 h-12 border-4 border-theme-blue border-t-transparent rounded-full animate-spin mx-auto mb-4"></div>
              <h3 className="text-lg font-bold text-slate-900 mb-1">Loading File Data...</h3>
              <p className="text-slate-500 text-sm">Please wait while we fetch the records for {selectedFileName}.</p>
            </div>
          )}

          {!isLoadingResults && selectedFileId && results.length > 0 && (
            <div className="bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden mb-12">
              <div className="p-6 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-slate-50">
                <div>
                  <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                    File: {selectedFileName}
                  </h2>
                  <p className="text-sm text-slate-500 mt-0.5">
                    {filterPhonePrefix
                      ? filterPhonePrefix === "__none__"
                        ? `Showing ${filteredResults.length} of ${results.length} rows without a phone number.`
                        : `Showing ${filteredResults.length} unique row${filteredResults.length === 1 ? "" : "s"} matching the phone filter${rawFilteredResults.length > filteredResults.length ? ` (${rawFilteredResults.length - filteredResults.length} duplicate${rawFilteredResults.length - filteredResults.length === 1 ? "" : "s"} removed)` : ""}.`
                      : `Viewing ${results.length} total rows from this specific upload.`}
                  </p>
                </div>

                <div className="flex items-center gap-3">
                  <button
                    className="bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 font-medium px-3.5 py-2 rounded-lg transition-colors shadow-2xs flex items-center gap-2 text-sm cursor-pointer"
                    onClick={downloadSingleCSV}
                    title="Download only this file"
                  >
                    <Download className="w-4 h-4 text-theme-blue" /> Download CSV
                  </button>

                  {selectedCount > 0 && (
                    <button
                      className="bg-gradient-to-r from-theme-peach to-theme-blue hover:opacity-95 text-slate-900 shadow-2xs font-semibold px-4 py-2 rounded-lg transition-colors flex items-center gap-2 text-sm cursor-pointer"
                      onClick={downloadCombinedCSV}
                      title={`Download combined CSV of ${selectedCount} selected files`}
                    >
                      <FileSpreadsheet className="w-4 h-4" /> Export Selected ({selectedCount})
                    </button>
                  )}
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm text-slate-600 whitespace-nowrap">
                  <thead className="bg-slate-100 border-b border-slate-200 text-slate-700 select-none">
                    <tr>
                      <th colSpan={expandedColumns.company ? 13 : 1} onClick={() => setExpandedColumns(s => ({...s, company: !s.company}))} className="px-4 py-3 border-r border-slate-200 text-center font-bold cursor-pointer hover:bg-slate-200 transition-colors group">
                        <div className="flex items-center justify-center gap-2">
                          Company Details
                          <span className="text-slate-400 bg-slate-200 rounded-full w-5 h-5 inline-flex items-center justify-center text-xs group-hover:bg-slate-300 transition-colors">
                            {expandedColumns.company ? '-' : '+'}
                          </span>
                        </div>
                      </th>
                      <th colSpan={expandedColumns.decisionMaker ? 5 : 1} onClick={() => setExpandedColumns(s => ({...s, decisionMaker: !s.decisionMaker}))} className="px-4 py-3 border-r border-slate-200 text-center font-bold cursor-pointer hover:bg-slate-200 transition-colors group">
                        <div className="flex items-center justify-center gap-2">
                          Decision Maker (CXO)
                          <span className="text-slate-400 bg-slate-200 rounded-full w-5 h-5 inline-flex items-center justify-center text-xs group-hover:bg-slate-300 transition-colors">
                            {expandedColumns.decisionMaker ? '-' : '+'}
                          </span>
                        </div>
                      </th>
                      <th colSpan={2} className="px-4 py-3 text-center font-bold bg-theme-blue/10/50">Status & Meta</th>
                    </tr>
                    <tr className="bg-white border-b border-slate-200 text-xs uppercase tracking-wider">
                      <th className="px-4 py-2 font-semibold border-r border-slate-100">Company Name</th>
                      {expandedColumns.company && (
                        <>
                          <th className="px-4 py-2 font-semibold">Industries</th>
                          <th className="px-4 py-2 font-semibold">Location</th>
                          <th className="px-4 py-2 font-semibold">Requirement</th>
                          <th className="px-4 py-2 font-semibold">Estimated Budget</th>
                          <th className="px-4 py-2 font-semibold">Date Declared</th>
                          <th className="px-4 py-2 font-semibold">Source Link</th>
                          <th className="px-4 py-2 font-semibold">Social Media Links</th>
                          <th className="px-4 py-2 font-semibold">Company Website</th>
                          <th className="px-4 py-2 font-semibold">Contact</th>
                          <th className="px-4 py-2 font-semibold">Employees</th>
                          <th className="px-4 py-2 font-semibold">Revenue</th>
                          <th className="px-4 py-2 border-r border-slate-200 font-semibold">Founder Name</th>
                        </>
                      )}
                      
                      <th className="px-4 py-2 font-semibold border-r border-slate-100">CXO's Name</th>
                      {expandedColumns.decisionMaker && (
                        <>
                          <th className="px-4 py-2 font-semibold">Email</th>
                          <th className="px-4 py-2 font-semibold">Phone</th>
                          <th className="px-4 py-2 font-semibold">Social Media Link</th>
                          <th className="px-4 py-2 border-r border-slate-200 font-semibold">Other Info</th>
                        </>
                      )}
                      
                      <th className="px-4 py-2 font-semibold text-center bg-theme-blue/10/50">Date Enriched</th>
                      <th className="px-4 py-2 font-semibold text-center bg-theme-blue/10/50">Eligible (Yes/No)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredResults.map((r, i) => (
                      <tr key={i} className="border-b border-slate-100 hover:bg-slate-50 transition-colors [&>td]:align-top">
                        <td className="px-4 py-3 font-medium text-slate-900 border-r border-slate-100">
                          <ExpandableText text={r.companyName} className="max-w-[200px]" />
                        </td>
                        {expandedColumns.company && (
                          <>
                            <td className="px-4 py-3"><ExpandableText text={r.industries} className="max-w-[250px]" /></td>
                            <td className="px-4 py-3"><ExpandableText text={r.location} className="max-w-[150px]" /></td>
                            <td className="px-4 py-3">
                              {r.requirement === "Pending Web Extraction" ? (
                                <span className="text-slate-400 italic text-xs bg-slate-100/50 px-2 py-1 rounded border border-slate-100">Pending Extraction</span>
                              ) : r.requirement === "No Requirement Detected" ? (
                                <span className="text-slate-400 italic text-xs">No Requirement Detected</span>
                              ) : (
                                <ExpandableText text={r.requirement} className="max-w-[250px]" />
                              )}
                            </td>
                            <td className="px-4 py-3 font-medium text-emerald-700">
                              {r.budget === "Pending Web Extraction" ? (
                                <span className="text-slate-400 italic text-xs bg-slate-100/50 px-2 py-1 rounded border border-slate-100">Pending Extraction</span>
                              ) : r.budget === "No Requirement Detected" ? (
                                <span className="text-slate-400 italic text-xs">-</span>
                              ) : (
                                r.budget || "-"
                              )}
                            </td>
                            <td className="px-4 py-3 text-slate-500 whitespace-nowrap">{r.requirementDate}</td>
                            <td className="px-4 py-3"><ExpandableText text={r.requirementSource} isLink className="max-w-[150px]" /></td>
                            <td className="px-4 py-3"><ExpandableText text={r.companySocialMedia} isLink className="max-w-[150px]" /></td>
                            <td className="px-4 py-3"><ExpandableText text={r.companyWebsite} isLink className="max-w-[150px]" /></td>
                            <td className="px-4 py-3 text-theme-blue"><ExpandableText text={r.companyContact} className="max-w-[150px]" /></td>
                            <td className="px-4 py-3">{r.employees || "-"}</td>
                            <td className="px-4 py-3">{r.revenue || "-"}</td>
                            <td className="px-4 py-3 border-r border-slate-200"><ExpandableText text={r.founderName} className="max-w-[150px]" /></td>
                          </>
                        )}
                        
                        <td className="px-4 py-3 font-medium text-slate-900 border-r border-slate-100"><ExpandableText text={r.cxoName} className="max-w-[150px]" /></td>
                        {expandedColumns.decisionMaker && (
                          <>
                            <td className="px-4 py-3"><ExpandableText text={r.cxoEmail} className="max-w-[150px]" /></td>
                            <td className="px-4 py-3"><ExpandableText text={r.cxoPhone} className="max-w-[150px]" /></td>
                            <td className="px-4 py-3"><ExpandableText text={r.cxoSocialMedia} isLink className="max-w-[150px]" /></td>
                            <td className="px-4 py-3 border-r border-slate-200"><ExpandableText text={r.cxoOther} className="max-w-[150px]" /></td>
                          </>
                        )}
                        
                        <td className="px-4 py-3 text-center bg-theme-blue/10/20 text-slate-500 text-xs font-medium">
                          {r.enrichedDate || "-"}
                        </td>
                        <td className="px-4 py-3 text-center bg-theme-blue/10/20">
                          <span className={`px-3 py-1 rounded-full text-xs font-bold inline-flex items-center justify-center min-w-[3rem] ${r.eligible === 'Yes' ? 'bg-green-100 text-green-700 border border-green-200' : 'bg-slate-100 text-slate-500 border border-slate-200'}`}>
                            {r.eligible}
                          </span>
                        </td>
                      </tr>
                    ))}
                    {filteredResults.length === 0 && (
                      <tr>
                        <td colSpan={15} className="px-4 py-12 text-center text-slate-500">
                          {filterPhonePrefix
                            ? "No records in this file match the selected phone filter."
                            : "No results found in this file."}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {!isLoadingResults && selectedFileId && results.length === 0 && (
            <div className="bg-white rounded-xl p-12 text-center shadow-sm border border-slate-200 text-slate-500">
              No results found in this file.
            </div>
          )}
        </div>
      </div>
    </>
  );
}
