import { t } from "../i18n";
import { Autocomplete } from "@base-ui/react/autocomplete";
import { ChevronDown } from "lucide-react";
import type { InputHTMLAttributes } from "react";
import { useDropdownPortal } from "./Select";

type Props = Omit<
  InputHTMLAttributes<HTMLInputElement>,
  "value" | "onChange" | "list" | "size"
> & {
  value: string;
  suggestions: string[];
  onValueChange: (value: string) => void;
  triggerLabel?: string;
  emptyLabel?: string;
};

export function SuggestionInput({
  value,
  suggestions,
  onValueChange,
  triggerLabel = t("Show existing collections"),
  emptyLabel = t("New collection — keep typing to name it."),
  ...inputProps
}: Props) {
  const { container, ref } = useDropdownPortal<HTMLInputElement>();
  return (
    <Autocomplete.Root
      items={suggestions}
      value={value}
      onValueChange={onValueChange}
      disabled={inputProps.disabled}
    >
      <Autocomplete.InputGroup className="servus-suggestion">
        <Autocomplete.Input {...inputProps} ref={ref} />
        {suggestions.length > 0 && (
          <Autocomplete.Trigger
            className="servus-suggestion-toggle"
            aria-label={triggerLabel}
          >
            <ChevronDown size={15} strokeWidth={1.8} />
          </Autocomplete.Trigger>
        )}
      </Autocomplete.InputGroup>
      <Autocomplete.Portal container={container ?? undefined}>
        <Autocomplete.Positioner
          className="servus-select-positioner"
          sideOffset={6}
          positionMethod="fixed"
          collisionPadding={12}
        >
          <Autocomplete.Popup className="servus-select-popup">
            <Autocomplete.Empty className="servus-select-empty">
              {emptyLabel}
            </Autocomplete.Empty>
            <Autocomplete.List className="servus-select-list">
              {(item: string) => (
                <Autocomplete.Item
                  className="servus-select-option"
                  key={item}
                  value={item}
                >
                  {item}
                </Autocomplete.Item>
              )}
            </Autocomplete.List>
          </Autocomplete.Popup>
        </Autocomplete.Positioner>
      </Autocomplete.Portal>
    </Autocomplete.Root>
  );
}
