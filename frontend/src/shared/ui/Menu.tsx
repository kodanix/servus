import { Menu as Primitive } from "@base-ui/react/menu";
import type { ReactNode } from "react";

export type MenuAction = {
  label: string;
  icon?: ReactNode;
  onSelect: () => void;
  danger?: boolean;
  disabled?: boolean;
};

/** A small list of actions behind one button. */
export function Menu({
  label,
  className,
  children,
  items,
}: {
  /** Accessible name of the button. */
  label: string;
  className?: string;
  /** What the button shows. */
  children: ReactNode;
  items: (MenuAction | null | false | undefined)[];
}) {
  return (
    <Primitive.Root>
      <Primitive.Trigger className={className} aria-label={label} title={label}>
        {children}
      </Primitive.Trigger>
      <Primitive.Portal>
        <Primitive.Positioner
          className="dropdown-positioner"
          sideOffset={6}
          align="start"
        >
          <Primitive.Popup className="menu-popup">
            {items.map(
              (item) =>
                item && (
                  <Primitive.Item
                    key={item.label}
                    className="menu-item"
                    data-danger={item.danger || undefined}
                    disabled={item.disabled}
                    onClick={item.onSelect}
                  >
                    {item.icon}
                    {item.label}
                  </Primitive.Item>
                ),
            )}
          </Primitive.Popup>
        </Primitive.Positioner>
      </Primitive.Portal>
    </Primitive.Root>
  );
}
