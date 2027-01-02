import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ExternalLink,
  ImagePlus,
  Pause,
  Play,
  Search,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  CAPE_CATEGORY_LABELS,
  OFFICIAL_CAPES,
  filterOfficialCapes,
  getOfficialCapeById,
  type CapeCategory,
  type CustomCapeAsset,
  type OfficialCapeEntry,
} from '../engine/capeCatalog';
import { CapeImportError, decodeCustomCapeFromFile } from '../engine/capeValidation';
import { useEditorStore } from '../stores/editorStore';
import { cn } from '../lib/utils';
import { Button } from './ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from './ui/dialog';
import { Input } from './ui/input';
import { SegmentedButton, SegmentedGroup } from './ui/segmented';
import { Tooltip, TooltipContent, TooltipLabel, TooltipTrigger } from './ui/tooltip';

const CATEGORY_ORDER: Array<CapeCategory | 'all'> = [
  'all',
  'event',
  'ownership',
  'staff',
  'community',
  'personal',
  'holiday',
];

function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

const CapeSpriteFrontCrop: React.FC<{
  src: string;
  alt: string;
  className?: string;
}> = ({ src, alt, className }) => (
  <div
    className={cn(
      'relative overflow-hidden border border-[#2b303a] bg-[#0e1013] shrink-0',
      className,
    )}
  >
    <img
      src={src}
      alt={alt}
      draggable={false}
      style={{
        position: 'absolute',
        width: '640%',
        height: '200%',
        maxWidth: 'none',
        left: '-10%',
        top: '-6.25%',
        imageRendering: 'pixelated',
      }}
    />
  </div>
);

export const CapeGalleryDialog: React.FC = () => {
  const open = useEditorStore((s) => s.showCapeGallery);
  const setOpen = useEditorStore((s) => s.setShowCapeGallery);
  const equippedCapeId = useEditorStore((s) => s.equippedCapeId);
  const customCape = useEditorStore((s) => s.customCape);
  const capeAnimated = useEditorStore((s) => s.capeAnimated);
  const equipOfficialCape = useEditorStore((s) => s.equipOfficialCape);
  const equipCustomCape = useEditorStore((s) => s.equipCustomCape);
  const removeCustomCape = useEditorStore((s) => s.removeCustomCape);
  const unequipCape = useEditorStore((s) => s.unequipCape);
  const toggleCapeAnimated = useEditorStore((s) => s.toggleCapeAnimated);
  const showToast = useEditorStore((s) => s.showToast);

  const [tab, setTab] = useState<'official' | 'custom'>('official');
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<CapeCategory | 'all'>('all');
  const [inspectedId, setInspectedId] = useState<string>(() => OFFICIAL_CAPES[0]?.id ?? 'migrator');

  const [pendingCustom, setPendingCustom] = useState<CustomCapeAsset | null>(null);
  const [customError, setCustomError] = useState<string | null>(null);
  const [isDecodingCustom, setIsDecodingCustom] = useState(false);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    if (equippedCapeId && equippedCapeId !== 'custom') {
      setInspectedId(equippedCapeId);
    }
  }, [open, equippedCapeId]);

  const categoryCounts = useMemo(() => {
    const counts: Record<CapeCategory | 'all', number> = {
      all: OFFICIAL_CAPES.length,
      event: 0,
      ownership: 0,
      staff: 0,
      community: 0,
      personal: 0,
      holiday: 0,
    };
    for (const c of OFFICIAL_CAPES) {
      counts[c.category] += 1;
    }
    return counts;
  }, []);

  const filteredCapes = useMemo(
    () => filterOfficialCapes(OFFICIAL_CAPES, search, category),
    [search, category],
  );

  const inspectedCape: OfficialCapeEntry | null = useMemo(() => {
    const explicit = getOfficialCapeById(inspectedId);
    if (explicit && filteredCapes.some((c) => c.id === explicit.id)) {
      return explicit;
    }
    return filteredCapes[0] ?? explicit ?? OFFICIAL_CAPES[0] ?? null;
  }, [inspectedId, filteredCapes]);

  const equippedOfficial = useMemo(
    () => (equippedCapeId && equippedCapeId !== 'custom' ? getOfficialCapeById(equippedCapeId) : null),
    [equippedCapeId],
  );

  const equippedLabel =
    equippedCapeId === 'custom' && customCape
      ? `Custom: ${customCape.name}`
      : equippedOfficial
        ? equippedOfficial.name
        : 'None equipped';

  const handleSelectOfficialCard = (cape: OfficialCapeEntry) => {
    setInspectedId(cape.id);
    equipOfficialCape(cape.id);
  };

  const handleCustomFile = async (file: File | null | undefined) => {
    if (!file) return;
    setCustomError(null);
    setIsDecodingCustom(true);
    try {
      const asset = await decodeCustomCapeFromFile(file);
      setPendingCustom(asset);
    } catch (err) {
      const msg =
        err instanceof CapeImportError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'Unable to load custom cape PNG.';
      setCustomError(msg);
    } finally {
      setIsDecodingCustom(false);
    }
  };

  const displayedCustom = pendingCustom ?? customCape;
  const isCustomActiveOnModel =
    equippedCapeId === 'custom' && Boolean(customCape) && (!pendingCustom || pendingCustom === customCape);

  const handleApplyCustom = () => {
    const target = pendingCustom ?? customCape;
    if (!target) return;
    equipCustomCape(target);
    setPendingCustom(null);
    showToast(`Applied custom cape "${target.name}"`, 'success');
  };

  const handleRemoveCustom = () => {
    setPendingCustom(null);
    setCustomError(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
    if (customCape) {
      removeCustomCape();
      showToast('Removed custom cape', 'neutral');
    }
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent
        data-testid="cape-gallery-dialog"
        className="flex h-[min(86vh,720px)] w-[min(94vw,900px)] max-w-[900px] flex-col gap-0 overflow-hidden p-0"
      >
        {/* Fixed Header */}
        <DialogHeader className="border-b border-[#262b34] bg-[#16191e] px-4 py-3 pr-11">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <DialogTitle className="flex items-center gap-2 text-sm">
                <Sparkles className="h-4 w-4 text-[#a3e635]" />
                <span>Minecraft Cape Gallery & 3D Preview</span>
              </DialogTitle>
              <DialogDescription className="mt-0.5 truncate text-[11px] text-[#8f98a6]">
                Preview-only on the 3D character ({equippedLabel}) — never alters your skin layers or PNG exports.
              </DialogDescription>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    size="xs"
                    variant={capeAnimated ? 'chipActive' : 'chip'}
                    data-testid="cape-motion-toggle"
                    aria-pressed={capeAnimated}
                    onClick={toggleCapeAnimated}
                  >
                    {capeAnimated ? (
                      <Play className="h-3 w-3" />
                    ) : (
                      <Pause className="h-3 w-3" />
                    )}
                    <span>{capeAnimated ? 'Animated' : 'Static'}</span>
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="bottom">
                  <TooltipLabel
                    label="Cape Motion"
                    description={
                      capeAnimated
                        ? 'Natural breeze & stride physics active'
                        : 'Cape held in clean static showcase pose'
                    }
                  />
                </TooltipContent>
              </Tooltip>

              <Button
                type="button"
                size="xs"
                variant="secondary"
                data-testid="cape-unequip-btn"
                disabled={!equippedCapeId}
                onClick={() => {
                  unequipCape();
                  showToast('Cape unequipped', 'neutral');
                }}
              >
                <X className="h-3 w-3" />
                <span>Unequip</span>
              </Button>
            </div>
          </div>

          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
            <SegmentedGroup>
              <SegmentedButton
                size="sm"
                selected={tab === 'official'}
                data-testid="cape-tab-official"
                onClick={() => setTab('official')}
              >
                Official Collection ({OFFICIAL_CAPES.length})
              </SegmentedButton>
              <SegmentedButton
                size="sm"
                selected={tab === 'custom'}
                data-testid="cape-tab-custom"
                onClick={() => setTab('custom')}
              >
                Custom Cape PNG
                {customCape && (
                  <span
                    className={cn(
                      'ml-1 inline-block h-1.5 w-1.5',
                      equippedCapeId === 'custom' ? 'bg-[#84cc16]' : 'bg-[#64748b]',
                    )}
                  />
                )}
              </SegmentedButton>
            </SegmentedGroup>

            {equippedCapeId && (
              <div className="flex items-center gap-1.5 border border-[#84cc16]/40 bg-[#1c2418] px-2 py-1 text-[10px] font-medium text-[#bef264]">
                <Check className="h-3 w-3 shrink-0" />
                <span className="max-w-[220px] truncate" data-testid="cape-equipped-badge">
                  Equipped: {equippedLabel}
                </span>
              </div>
            )}
          </div>
        </DialogHeader>

        {/* Official Collection View */}
        {tab === 'official' ? (
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
            {/* Search & Category Filter Toolbar */}
            <div className="flex flex-col gap-2 border-b border-[#262b34] bg-[#14171c] px-4 py-2.5">
              <div className="relative flex items-center">
                <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-[#64748b]" />
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search 60 documented capes by name, year, edition, or origin..."
                  aria-label="Search official Minecraft capes"
                  data-testid="cape-search-input"
                  size="sm"
                  className="pl-8 pr-8"
                />
                {search && (
                  <button
                    type="button"
                    aria-label="Clear cape search"
                    onClick={() => setSearch('')}
                    className="absolute right-2 p-0.5 text-[#8f98a6] hover:text-[#e8ecf2]"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1">
                {CATEGORY_ORDER.map((cat) => {
                  const selected = category === cat;
                  return (
                    <Button
                      key={cat}
                      type="button"
                      size="xs"
                      variant={selected ? 'chipActive' : 'chip'}
                      data-testid={`cape-filter-${cat}`}
                      aria-pressed={selected}
                      onClick={() => setCategory(cat)}
                    >
                      <span>{CAPE_CATEGORY_LABELS[cat]}</span>
                      <span className="font-[var(--font-mono)] text-[9px] text-[#8f98a6]">
                        {categoryCounts[cat]}
                      </span>
                    </Button>
                  );
                })}
              </div>
            </div>

            {/* Split Grid + Inspector */}
            <div className="grid min-h-0 flex-1 grid-cols-1 overflow-hidden md:grid-cols-[1fr_276px]">
              {/* Cape Cards Grid */}
              <div
                data-testid="cape-grid-scroll"
                className="min-h-0 overflow-y-auto p-3"
              >
                {filteredCapes.length === 0 ? (
                  <div className="flex h-full min-h-[220px] flex-col items-center justify-center gap-2 border border-dashed border-[#2b303a] bg-[#121417] p-6 text-center">
                    <p className="text-xs font-medium text-[#c5ccd7]">
                      No capes matched "{search}" in {CAPE_CATEGORY_LABELS[category]}.
                    </p>
                    <Button
                      type="button"
                      size="xs"
                      variant="secondary"
                      onClick={() => {
                        setSearch('');
                        setCategory('all');
                      }}
                    >
                      Reset Filters
                    </Button>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
                    {filteredCapes.map((cape) => {
                      const isEquipped = equippedCapeId === cape.id;
                      const isInspected = inspectedCape?.id === cape.id;
                      return (
                        <button
                          key={cape.id}
                          type="button"
                          data-testid={`cape-card-${cape.id}`}
                          aria-pressed={isEquipped}
                          onClick={() => handleSelectOfficialCard(cape)}
                          className={cn(
                            'group relative flex flex-col items-center gap-2 rounded-none border p-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#84cc16]',
                            isEquipped
                              ? 'border-[#84cc16] bg-[#1c2418] shadow-[inset_0_-2px_0_0_#84cc16]'
                              : isInspected
                                ? 'border-[#4b5565] bg-[#1e232b]'
                                : 'border-[#262b34] bg-[#121417] hover:border-[#3e4654] hover:bg-[#191d24]',
                          )}
                        >
                          {isEquipped && (
                            <span className="absolute right-1.5 top-1.5 border border-[#84cc16]/60 bg-[#1a2216] px-1 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-[#bef264]">
                              Equipped
                            </span>
                          )}
                          <div className="w-full min-w-0 text-center">
                            <div className="truncate text-[11px] font-semibold text-[#e8ecf2]">
                              {cape.name}
                            </div>
                            <div className="mt-0.5 flex items-center justify-center gap-1.5 text-[10px] text-[#8f98a6]">
                              <span className="truncate">{cape.edition.replace(' Edition', '')}</span>
                              <span className="font-[var(--font-mono)] tabular-nums">{cape.year}</span>
                            </div>
                          </div>
                          <CapeSpriteFrontCrop
                            src={cape.textureUrl}
                            alt={`${cape.name} preview`}
                            className="h-[76px] w-[48px]"
                          />
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Right Details Inspector */}
              {inspectedCape && (
                <aside
                  data-testid="cape-inspector"
                  className="flex min-h-0 flex-col gap-3 overflow-y-auto border-t border-[#262b34] bg-[#16191e] p-3.5 md:border-l md:border-t-0"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[10px] font-medium uppercase tracking-wider text-[#a3e635]">
                        {CAPE_CATEGORY_LABELS[inspectedCape.category]}
                      </div>
                      <h3 className="mt-0.5 text-sm font-semibold leading-snug text-[#e8ecf2]">
                        {inspectedCape.name}
                      </h3>
                    </div>
                  </div>

                  {/* Front + Full 64x32 Sheet Previews */}
                  <div className="flex items-end gap-2.5 border border-[#262b34] bg-[#121417] p-2.5">
                    <div className="flex flex-col items-center gap-1">
                      <CapeSpriteFrontCrop
                        src={inspectedCape.textureUrl}
                        alt={`${inspectedCape.name} front`}
                        className="h-[112px] w-[70px]"
                      />
                      <span className="text-[9px] text-[#7c8594]">Back View</span>
                    </div>
                    <div className="flex min-w-0 flex-1 flex-col items-center gap-1">
                      <div className="flex w-full items-center justify-center border border-[#2b303a] bg-[#0e1013] p-1">
                        <img
                          src={inspectedCape.textureUrl}
                          alt={`${inspectedCape.name} 64x32 texture sheet`}
                          draggable={false}
                          className="h-[64px] w-[128px] max-w-full"
                          style={{ imageRendering: 'pixelated' }}
                        />
                      </div>
                      <span className="text-[9px] text-[#7c8594]">64×32 UV Sheet</span>
                    </div>
                  </div>

                  <p className="text-[11px] leading-relaxed text-[#c5ccd7]">
                    {inspectedCape.description}
                  </p>

                  <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 border border-[#262b34] bg-[#121417] p-2.5 text-[11px]">
                    <dt className="text-[#8f98a6]">Released</dt>
                    <dd className="text-right font-[var(--font-mono)] text-[#e8ecf2]">
                      {inspectedCape.releaseDate}
                    </dd>
                    <dt className="text-[#8f98a6]">Edition</dt>
                    <dd className="text-right text-[#e8ecf2]">{inspectedCape.edition}</dd>
                    <dt className="text-[#8f98a6]">Source</dt>
                    <dd className="text-right text-[#c5ccd7]">{inspectedCape.sourceLabel}</dd>
                    {inspectedCape.textureHash && (
                      <>
                        <dt className="text-[#8f98a6]">Texture</dt>
                        <dd className="truncate text-right font-[var(--font-mono)] text-[10px] text-[#8f98a6]">
                          {inspectedCape.textureHash.slice(0, 14)}…
                        </dd>
                      </>
                    )}
                  </dl>

                  <div className="flex items-center gap-2 text-[10px]">
                    <a
                      href={inspectedCape.wikiUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[#a3e635] hover:underline"
                    >
                      <span>Minecraft Wiki Reference</span>
                      <ExternalLink className="h-2.5 w-2.5" />
                    </a>
                  </div>

                  <div className="mt-auto flex flex-col gap-1.5 pt-1">
                    {equippedCapeId === inspectedCape.id ? (
                      <Button
                        type="button"
                        variant="secondary"
                        data-testid="cape-inspector-equip-btn"
                        onClick={() => unequipCape()}
                      >
                        <X className="h-3.5 w-3.5" />
                        <span>Unequip Cape</span>
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        variant="default"
                        data-testid="cape-inspector-equip-btn"
                        onClick={() => equipOfficialCape(inspectedCape.id)}
                      >
                        <Check className="h-3.5 w-3.5" />
                        <span>Equip Cape</span>
                      </Button>
                    )}
                  </div>
                </aside>
              )}
            </div>
          </div>
        ) : (
          /* Custom Cape Import & Preview Tab */
          <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 overflow-y-auto p-4 md:grid-cols-2">
            {/* Left Upload / Validation Dropzone */}
            <div className="flex flex-col gap-3">
              <div
                role="button"
                tabIndex={0}
                onClick={() => fileInputRef.current?.click()}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    fileInputRef.current?.click();
                  }
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDraggingFile(true);
                }}
                onDragLeave={() => setIsDraggingFile(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDraggingFile(false);
                  void handleCustomFile(e.dataTransfer.files?.[0]);
                }}
                className={cn(
                  'flex min-h-[210px] cursor-pointer flex-col items-center justify-center gap-2.5 border border-dashed p-6 text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#84cc16]',
                  isDraggingFile
                    ? 'border-[#84cc16] bg-[#1c2418]'
                    : 'border-[#343b48] bg-[#121417] hover:border-[#4c5669] hover:bg-[#171a20]',
                )}
              >
                <div className="flex h-10 w-10 items-center justify-center border border-[#2b303a] bg-[#191c21] text-[#a3e635]">
                  <Upload className="h-5 w-5" />
                </div>
                <div>
                  <div className="text-xs font-semibold text-[#e8ecf2]">
                    {isDecodingCustom ? 'Validating PNG cape texture…' : 'Drop a custom Minecraft cape PNG here'}
                  </div>
                  <p className="mt-1 text-[11px] text-[#8f98a6]">
                    Supports standard <span className="font-[var(--font-mono)] text-[#c5ccd7]">64×32</span> and 2:1 HD cape textures up to{' '}
                    <span className="font-[var(--font-mono)] text-[#c5ccd7]">1024×512</span>.
                  </p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  data-testid="custom-cape-browse-btn"
                  onClick={(e) => {
                    e.stopPropagation();
                    fileInputRef.current?.click();
                  }}
                >
                  <ImagePlus className="h-3.5 w-3.5" />
                  <span>Choose Cape PNG…</span>
                </Button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".png,image/png"
                  data-testid="custom-cape-file-input"
                  className="hidden"
                  onChange={(e) => {
                    void handleCustomFile(e.target.files?.[0]);
                  }}
                />
              </div>

              {customError && (
                <div
                  role="alert"
                  data-testid="custom-cape-error"
                  className="border border-[#ef4444]/60 bg-[#2a1717] px-3 py-2 text-[11px] text-[#fca5a5]"
                >
                  {customError}
                </div>
              )}

              <div className="border border-[#262b34] bg-[#16191e] p-3 text-[11px] text-[#8f98a6]">
                <div className="font-semibold text-[#c5ccd7]">Cape UV & Preview Notes</div>
                <ul className="mt-1.5 list-disc space-y-1 pl-4">
                  <li>Standard Minecraft cape layout: front artwork at (1, 1, 10, 16), edges & back at (0..22, 0..17).</li>
                  <li>64×64 player skin PNGs are rejected automatically so skins are not stretched across the cape mesh.</li>
                  <li>Custom capes are held only for 3D preview and never enter skin layers or exported skin PNGs.</li>
                </ul>
              </div>
            </div>

            {/* Right Preview Before Apply */}
            <div className="flex flex-col gap-3 border border-[#262b34] bg-[#16191e] p-4">
              <div className="flex items-center justify-between gap-2 border-b border-[#262b34] pb-2">
                <div>
                  <h3 className="text-xs font-semibold text-[#e8ecf2]">Custom Cape Preview</h3>
                  <p className="text-[10px] text-[#8f98a6]">
                    Inspect the front artwork and full texture sheet before applying.
                  </p>
                </div>
                {displayedCustom && (
                  <span
                    className={cn(
                      'shrink-0 whitespace-nowrap border px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide',
                      isCustomActiveOnModel
                        ? 'border-[#84cc16]/60 bg-[#1c2418] text-[#bef264]'
                        : 'border-[#3e4654] bg-[#121417] text-[#c5ccd7]',
                    )}
                  >
                    {isCustomActiveOnModel ? 'Active on 3D' : 'Ready to Apply'}
                  </span>
                )}
              </div>

              {displayedCustom ? (
                <>
                  <div className="flex items-center justify-center gap-4 border border-[#262b34] bg-[#121417] p-4">
                    <div className="flex flex-col items-center gap-1">
                      <div className="border border-[#2b303a] bg-[#0e1013] p-1">
                        <img
                          src={displayedCustom.frontThumbnailUrl}
                          alt={`${displayedCustom.name} front preview`}
                          className="h-[128px] w-[80px]"
                          style={{ imageRendering: 'pixelated' }}
                        />
                      </div>
                      <span className="text-[10px] text-[#7c8594]">Front Face</span>
                    </div>

                    <div className="flex flex-col items-center gap-1">
                      <div className="border border-[#2b303a] bg-[#0e1013] p-1">
                        <img
                          src={displayedCustom.sheetThumbnailUrl}
                          alt={`${displayedCustom.name} texture sheet preview`}
                          className="h-[80px] w-[160px]"
                          style={{ imageRendering: 'pixelated' }}
                        />
                      </div>
                      <span className="text-[10px] text-[#7c8594]">Full Cape Sheet</span>
                    </div>
                  </div>

                  <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 border border-[#262b34] bg-[#121417] p-2.5 text-[11px]">
                    <dt className="text-[#8f98a6]">File</dt>
                    <dd className="truncate text-right font-medium text-[#e8ecf2]">
                      {displayedCustom.name}
                    </dd>
                    <dt className="text-[#8f98a6]">Resolution</dt>
                    <dd className="text-right font-[var(--font-mono)] text-[#e8ecf2]">
                      {displayedCustom.width}×{displayedCustom.height}{' '}
                      {displayedCustom.isHd ? '(HD 2:1)' : '(Standard)'}
                    </dd>
                    <dt className="text-[#8f98a6]">File Size</dt>
                    <dd className="text-right font-[var(--font-mono)] text-[#c5ccd7]">
                      {formatBytes(displayedCustom.fileSizeBytes)}
                    </dd>
                  </dl>

                  <div className="mt-auto flex items-center gap-2 pt-1">
                    <Button
                      type="button"
                      variant="default"
                      className="flex-1"
                      data-testid="custom-cape-apply-btn"
                      onClick={handleApplyCustom}
                    >
                      <Check className="h-3.5 w-3.5" />
                      <span>{isCustomActiveOnModel ? 'Re-Apply Custom Cape' : 'Apply Custom Cape'}</span>
                    </Button>
                    <Button
                      type="button"
                      variant="destructive"
                      data-testid="custom-cape-remove-btn"
                      onClick={handleRemoveCustom}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Remove</span>
                    </Button>
                  </div>
                </>
              ) : (
                <div className="flex flex-1 flex-col items-center justify-center border border-dashed border-[#262b34] bg-[#121417] p-6 text-center text-xs text-[#7c8594]">
                  No custom cape loaded yet. Choose a 64×32 or 2:1 HD PNG texture to preview it here.
                </div>
              )}
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
};
