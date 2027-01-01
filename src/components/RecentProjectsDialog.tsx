import React, { useCallback, useEffect, useState } from 'react';
import { Clock, Download, FolderOpen, Layers, Trash2 } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from './ui/dialog';
import { Button } from './ui/button';
import { Tooltip, TooltipContent, TooltipLabel, TooltipTrigger } from './ui/tooltip';
import {
  deleteRecentProject,
  formatByteSize,
  formatRelativeTime,
  getRecentProject,
  listRecentProjects,
  type StoredProjectRecord,
  type StoredProjectSummary,
} from '../engine/projectStorage';
import { triggerKsspDownload } from '../engine/projectFormat';
import { buildRecentProjectContextMenu } from '../engine/contextMenuBuilders';
import { useEditorStore } from '../stores/editorStore';
import { openContextMenuFromEvent } from '../stores/contextMenuStore';

interface RecentProjectsDialogProps {
  open: boolean;
  currentProjectId: string;
  onOpenChange: (open: boolean) => void;
  onOpenProject: (record: StoredProjectRecord) => void;
}

export const RecentProjectsDialog: React.FC<RecentProjectsDialogProps> = ({
  open,
  currentProjectId,
  onOpenChange,
  onOpenProject,
}) => {
  const [projects, setProjects] = useState<StoredProjectSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const showToast = useEditorStore((s) => s.showToast);

  const refreshList = useCallback(async () => {
    setLoading(true);
    setError(null);
    const res = await listRecentProjects();
    setLoading(false);
    if (!res.ok) {
      setError(res.error ?? 'Could not load recent projects from browser storage.');
    }
    setProjects(res.data ?? []);
  }, []);

  useEffect(() => {
    if (open) {
      void refreshList();
    }
  }, [open, refreshList]);

  const handleOpen = async (summary: StoredProjectSummary) => {
    const res = await getRecentProject(summary.id);
    if (!res.ok || !res.data) {
      showToast(res.error ?? 'Could not open project snapshot.', 'error');
      return;
    }
    onOpenChange(false);
    onOpenProject(res.data);
  };

  const handleDownload = async (summary: StoredProjectSummary) => {
    const res = await getRecentProject(summary.id);
    if (!res.ok || !res.data) {
      showToast(res.error ?? 'Could not read project archive.', 'error');
      return;
    }
    const fileName = triggerKsspDownload(res.data.ksspBytes, res.data.name);
    showToast(`Downloaded "${fileName}"`, 'success');
  };

  const handleDelete = async (summary: StoredProjectSummary) => {
    const res = await deleteRecentProject(summary.id);
    if (!res.ok) {
      showToast(res.error ?? 'Failed to delete recent project.', 'error');
      return;
    }
    setProjects((prev) => prev.filter((item) => item.id !== summary.id));
    showToast(`Removed "${summary.name}" from recent projects`, 'neutral');
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-testid="recent-projects-dialog"
        className="max-w-lg"
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Clock className="h-4 w-4 text-[#a3e635]" />
            <span>Recent Projects</span>
          </DialogTitle>
          <DialogDescription>
            Local snapshots stored in your browser as lossless .kssp archives (up to 12 most recent).
          </DialogDescription>
        </DialogHeader>

        <div className="max-h-[55vh] space-y-1.5 overflow-y-auto pr-0.5">
          {loading && (
            <div className="rounded-none border border-[#262b34] bg-[#13161b] px-4 py-8 text-center text-xs text-[#8f98a6]">
              Loading saved projects…
            </div>
          )}

          {!loading && error && (
            <div className="rounded-none border border-[#ef4444]/40 bg-[#2a1717] px-3 py-2.5 text-xs text-[#fca5a5]">
              {error}
            </div>
          )}

          {!loading && projects.length === 0 && !error && (
            <div className="rounded-none border border-dashed border-[#2b303a] bg-[#13161b] px-4 py-10 text-center">
              <FolderOpen className="mx-auto mb-2 h-6 w-6 text-[#555e6e]" />
              <p className="text-xs font-medium text-[#c5ccd7]">No recent projects yet</p>
              <p className="mt-1 text-[11px] text-[#7c8796]">
                Projects are automatically backed up here as you edit or save.
              </p>
            </div>
          )}

          {!loading &&
            projects.map((item) => {
              const isCurrent = item.id === currentProjectId;
              return (
                <div
                  key={item.id}
                  data-testid={`recent-project-row-${item.id}`}
                  onContextMenu={(e) => {
                    openContextMenuFromEvent(e, 'recent-project', () =>
                      buildRecentProjectContextMenu({
                        projectName: item.name,
                        onOpen: () => void handleOpen(item),
                        onDownload: () => void handleDownload(item),
                        onDelete: () => void handleDelete(item),
                      }),
                    );
                  }}
                  className="group flex items-center gap-2.5 rounded-none border border-[#262b34] bg-[#14171c] p-2 transition-colors hover:border-[#3b4452] hover:bg-[#1a1f27]"
                >
                  {/* Thumbnail Preview */}
                  <div className="checkerboard-dark flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-none border border-[#2b303a]">
                    {item.thumbnailDataUrl ? (
                      <img
                        src={item.thumbnailDataUrl}
                        alt={item.name}
                        className="h-full w-full object-contain [image-rendering:pixelated]"
                      />
                    ) : (
                      <Layers className="h-4 w-4 text-[#5b6474]" />
                    )}
                  </div>

                  {/* Metadata */}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate text-xs font-medium text-[#e8ecf2]">
                        {item.name}
                      </span>
                      {isCurrent && (
                        <span className="shrink-0 rounded-none border border-[#84cc16]/45 bg-[#1f2918] px-1.5 py-px text-[9px] font-medium text-[#bef264]">
                          Open
                        </span>
                      )}
                      {item.hasUnsavedChanges && (
                        <span className="shrink-0 rounded-none border border-[#f59e0b]/45 bg-[#2a1f0f] px-1.5 py-px text-[9px] font-medium text-[#fde68a]">
                          Edited
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 font-[var(--font-mono)] text-[10px] text-[#7c8796]">
                      <span>{item.model === 'slim' ? 'Slim' : 'Classic'}</span>
                      <span>·</span>
                      <span>{item.layerCount} {item.layerCount === 1 ? 'layer' : 'layers'}</span>
                      <span>·</span>
                      <span>{formatByteSize(item.byteSize)}</span>
                      <span>·</span>
                      <span>{formatRelativeTime(item.updatedAt)}</span>
                    </div>
                  </div>

                  {/* Actions */}
                  <div className="flex shrink-0 items-center gap-1">
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => void handleOpen(item)}
                      className="h-7 px-2.5 text-[11px]"
                    >
                      Open
                    </Button>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button
                          variant="ghost"
                          size="iconSm"
                          onClick={() => void handleDownload(item)}
                          aria-label={`Download ${item.name} as .kssp`}
                        >
                          <Download className="h-3.5 w-3.5" />
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent side="top">
                        <TooltipLabel label="Download .kssp" />
                      </TooltipContent>
                    </Tooltip>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button
                          variant="ghost"
                          size="iconSm"
                          onClick={() => void handleDelete(item)}
                          aria-label={`Delete ${item.name} from recent projects`}
                          className="text-[#98a2b1] hover:bg-[#2b1a1a] hover:text-[#f87171]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent side="top">
                        <TooltipLabel label="Remove from Recents" />
                      </TooltipContent>
                    </Tooltip>
                  </div>
                </div>
              );
            })}
        </div>

        <div className="flex justify-end pt-1">
          <Button variant="secondary" size="sm" onClick={() => onOpenChange(false)}>
            Close
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
};
