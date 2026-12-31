import React from 'react';
import { Eye, EyeOff, Trash2 } from 'lucide-react';
import { Slider } from './ui/slider';
import { useSkinStore } from '../stores/skinStore';
import { useEditorStore } from '../stores/editorStore';
import type { LayerId } from '../types/skin';
import { cn } from '../lib/utils';

export const LayerPanel: React.FC = () => {
  const activeLayer = useSkinStore((s) => s.activeLayer);
  const layers = useSkinStore((s) => s.layers);
  const setActiveLayer = useSkinStore((s) => s.setActiveLayer);
  const toggleLayerVisibility = useSkinStore((s) => s.toggleLayerVisibility);
  const setLayerOpacity = useSkinStore((s) => s.setLayerOpacity);
  const clearLayer = useSkinStore((s) => s.clearLayer);
  const showToast = useEditorStore((s) => s.showToast);

  const layerOrder: LayerId[] = ['outer', 'base'];

  const handleClear = (id: LayerId) => {
    clearLayer(id);
    showToast(`Cleared ${id === 'base' ? 'Inner Layer' : 'Outer Layer'}`, 'neutral');
  };

  return (
    <div className="space-y-1.5" aria-label="Skin layers">
      {layerOrder.map((id) => {
        const layer = layers[id];
        const isActive = activeLayer === id;
        const shortcut = id === 'base' ? '1' : '2';
        const subtitle = id === 'base' ? 'Base' : 'Overlay';
        return (
          <div
            key={id}
            className={cn(
              'rounded-md border p-2 transition-colors',
              isActive
                ? 'border-[#84cc16]/45 bg-[#20261e]'
                : 'border-[#2b303a] bg-[#16191e] hover:border-[#373e4b]',
            )}
          >
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setActiveLayer(id)}
                aria-pressed={isActive}
                title={`Edit ${layer.name} (${subtitle})`}
                className="flex min-w-0 flex-1 items-center gap-2 text-left"
              >
                <span
                  className={cn(
                    'h-2.5 w-2.5 shrink-0 rounded-[2px] border',
                    isActive
                      ? 'border-[#a3e635] bg-[#84cc16]'
                      : 'border-[#464e5c] bg-transparent',
                  )}
                  aria-hidden="true"
                />
                <span
                  className={cn(
                    'truncate text-xs font-medium',
                    isActive ? 'text-[#e8ecf2]' : 'text-[#98a2b1]',
                  )}
                >
                  {layer.name}
                </span>
                {!layer.visible && (
                  <span className="shrink-0 text-[9px] font-medium uppercase tracking-wide text-[#687382]">
                    Hidden
                  </span>
                )}
              </button>

              <div className="flex items-center gap-0.5 shrink-0">
                <button
                  type="button"
                  onClick={() => toggleLayerVisibility(id)}
                  aria-label={`${layer.visible ? 'Hide' : 'Show'} ${layer.name}`}
                  aria-pressed={layer.visible}
                  title={`${layer.visible ? 'Hide' : 'Show'} ${layer.name} (${shortcut})`}
                  className={cn(
                    'flex h-6 w-6 items-center justify-center rounded-[4px] transition-colors',
                    layer.visible
                      ? 'bg-[#84cc16]/12 text-[#a3e635] hover:bg-[#84cc16]/22'
                      : 'text-[#5b6370] hover:bg-[#2a2f38] hover:text-[#98a2b1]',
                  )}
                >
                  {layer.visible ? (
                    <Eye className="h-3.5 w-3.5" />
                  ) : (
                    <EyeOff className="h-3.5 w-3.5" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => handleClear(id)}
                  aria-label={`Clear ${layer.name}`}
                  title={`Clear ${layer.name} (undoable)`}
                  className="flex h-6 w-6 items-center justify-center rounded-[4px] text-[#7b8594] transition-colors hover:bg-[#3b1c1c] hover:text-[#fca5a5]"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            </div>

            <div className="mt-2 flex items-center gap-2">
              <span className="text-[10px] text-[#7b8594] w-11 shrink-0">Opacity</span>
              <Slider
                value={[Math.round(layer.opacity * 100)]}
                min={0}
                max={100}
                step={1}
                aria-label={`${layer.name} opacity`}
                onValueChange={([v]) => setLayerOpacity(id, v / 100)}
                className="flex-1"
              />
              <span className="w-8 text-right font-[var(--font-mono)] text-[10px] tabular-nums text-[#98a2b1]">
                {Math.round(layer.opacity * 100)}%
              </span>
            </div>
          </div>
        );
      })}
    </div>
  );
};
