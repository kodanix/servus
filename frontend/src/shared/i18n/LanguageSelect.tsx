import { Combobox } from "@base-ui/react/combobox";
import { Check, ChevronDown, Search } from "lucide-react";
import { changeLocale, getLocale, languages, matchesSettings, t } from ".";
import { useDropdownPortal } from "../ui/Select";

type Language = (typeof languages)[number];

export function LanguageSelect() {
  const { container, ref } = useDropdownPortal<HTMLButtonElement>();
  const current = languages.find((item) => item.code === getLocale())!;
  const names = new Intl.DisplayNames([getLocale(), "en"], {
    type: "language",
  });
  const englishNames = new Intl.DisplayNames(["en"], { type: "language" });
  return (
    <Combobox.Root
      items={languages}
      value={current}
      itemToStringLabel={(item: Language) => item.name}
      filter={(item, query) =>
        matchesSettings(query, [
          item.name,
          item.code,
          names.of(item.code) || "",
          englishNames.of(item.code) || "",
        ])
      }
      onValueChange={(item) => {
        if (item) changeLocale(item.code);
      }}
    >
      <Combobox.Trigger
        ref={ref}
        className="servus-select"
        aria-label={t("Application language")}
      >
        <span className="servus-select-value" lang={current.code}>
          {current.name}
        </span>
        <Combobox.Icon className="servus-select-chevron">
          <ChevronDown size={15} />
        </Combobox.Icon>
      </Combobox.Trigger>
      <Combobox.Portal container={container ?? undefined}>
        <Combobox.Positioner
          className="servus-select-positioner"
          sideOffset={6}
          align="start"
          positionMethod="fixed"
          collisionPadding={12}
        >
          <Combobox.Popup className="servus-select-popup language-popup">
            <div className="language-search">
              <Search size={16} aria-hidden="true" />
              <Combobox.Input
                aria-label={t("Search languages")}
                placeholder={t("Search languages")}
              />
            </div>
            <Combobox.Empty className="servus-select-empty">
              {t("No languages found.")}
            </Combobox.Empty>
            <Combobox.List className="servus-select-list">
              {(item: Language) => (
                <Combobox.Item
                  key={item.code}
                  value={item}
                  className="servus-select-option"
                  lang={item.code}
                >
                  <span className="servus-select-option-text">{item.name}</span>
                  <Combobox.ItemIndicator className="servus-select-check">
                    <Check size={15} />
                  </Combobox.ItemIndicator>
                </Combobox.Item>
              )}
            </Combobox.List>
          </Combobox.Popup>
        </Combobox.Positioner>
      </Combobox.Portal>
    </Combobox.Root>
  );
}
