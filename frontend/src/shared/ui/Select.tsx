import { t } from "../i18n";
import { Select as Primitive } from "@base-ui/react/select";
import { Check, ChevronDown } from "lucide-react";
import type { ButtonHTMLAttributes, ReactNode } from "react";
import {
  Children,
  Fragment,
  isValidElement,
  useCallback,
  useState,
} from "react";
import "./select.css";

type Option = {
  value: string;
  label: string;
  disabled?: boolean;
  group?: string;
};

function textContent(children: ReactNode): string {
  return Children.toArray(children)
    .map((child) =>
      isValidElement<{ children?: ReactNode }>(child)
        ? textContent(child.props.children)
        : String(child),
    )
    .join("");
}

// Keep options declarative at call sites. They are data, never native menu DOM.
function readOptions(
  children: ReactNode,
  group?: string,
  disabled = false,
): Option[] {
  return Children.toArray(children).flatMap((child) => {
    if (
      !isValidElement<{
        children?: ReactNode;
        value?: string | number;
        label?: string;
        disabled?: boolean;
      }>(child)
    )
      return [];
    if (child.type === Fragment)
      return readOptions(child.props.children, group, disabled);
    if (child.type === "optgroup")
      return readOptions(
        child.props.children,
        child.props.label,
        disabled || child.props.disabled,
      );
    if (child.type !== "option") return [];
    const label = child.props.label ?? textContent(child.props.children);
    return [
      {
        value: String(child.props.value ?? label),
        label,
        disabled: disabled || child.props.disabled,
        group,
      },
    ];
  });
}

// Native modal dialogs live in the top layer. Body portals would be inert behind them.
export function useDropdownPortal<T extends HTMLElement>() {
  const [container, setContainer] = useState<HTMLDialogElement | null>(null);
  const ref = useCallback((node: T | null) => {
    setContainer(node?.closest("dialog") ?? null);
  }, []);
  return { container, ref };
}

type CommonProps = Pick<
  ButtonHTMLAttributes<HTMLButtonElement>,
  | "id"
  | "title"
  | "className"
  | "disabled"
  | "autoFocus"
  | "tabIndex"
  | "aria-label"
  | "aria-labelledby"
  | "aria-describedby"
  | "aria-invalid"
> & {
  children: ReactNode;
  name?: string;
  form?: string;
  required?: boolean;
  placeholder?: string;
  onOpenChange?: (open: boolean) => void;
};

type SelectProps = CommonProps &
  (
    | {
        multiple?: false;
        value: string | number;
        onValueChange: (value: string) => void;
      }
    | {
        multiple: true;
        value: string[];
        onValueChange: (value: string[]) => void;
      }
  );

export function Select(props: SelectProps) {
  const {
    children,
    value,
    onValueChange: _onValueChange,
    multiple = false,
    placeholder = t("Choose an option"),
    className = "",
    disabled,
    name,
    form,
    required,
    onOpenChange,
    ...triggerProps
  } = props;
  const { container, ref } = useDropdownPortal<HTMLButtonElement>();
  const options = readOptions(children);
  const selected = Array.isArray(value) ? value : [String(value)];
  const labels = selected
    .map((v) => options.find((o) => o.value === v)?.label)
    .filter(Boolean);
  const display =
    labels.length > 2 ? `${labels.length} selected` : labels.join(", ");

  return (
    <Primitive.Root<string, boolean>
      items={options}
      value={multiple ? selected : selected[0]}
      multiple={multiple}
      disabled={disabled || !options.some((option) => !option.disabled)}
      name={name}
      form={form}
      required={required}
      modal={false}
      onOpenChange={onOpenChange}
      onValueChange={(next) => {
        if (props.multiple)
          props.onValueChange(Array.isArray(next) ? next : []);
        else props.onValueChange(typeof next === "string" ? next : "");
      }}
    >
      <Primitive.Trigger
        {...triggerProps}
        ref={ref}
        className={`servus-select ${className}`}
        title={triggerProps.title ?? (labels.join(", ") || placeholder)}
      >
        <Primitive.Value className="servus-select-value">
          {display || placeholder}
        </Primitive.Value>
        <Primitive.Icon className="servus-select-chevron">
          <ChevronDown size={15} strokeWidth={1.8} />
        </Primitive.Icon>
      </Primitive.Trigger>
      <Primitive.Portal container={container ?? undefined}>
        <Primitive.Positioner
          className="servus-select-positioner"
          sideOffset={6}
          align="start"
          alignItemWithTrigger={false}
          positionMethod="fixed"
          collisionPadding={12}
        >
          <Primitive.Popup className="servus-select-popup">
            {multiple && (
              <div className="servus-select-caption">
                {t("Select any combination")}
              </div>
            )}
            <Primitive.List className="servus-select-list">
              {options.map((option, index) => (
                <Fragment key={option.value}>
                  {option.group &&
                    option.group !== options[index - 1]?.group && (
                      <div className="servus-select-caption">
                        {option.group}
                      </div>
                    )}
                  <Primitive.Item
                    className="servus-select-option"
                    value={option.value}
                    disabled={option.disabled}
                    data-value={option.value}
                    label={option.label}
                  >
                    <Primitive.ItemText className="servus-select-option-text">
                      {option.label}
                    </Primitive.ItemText>
                    <Primitive.ItemIndicator className="servus-select-check">
                      <Check size={15} strokeWidth={2} />
                    </Primitive.ItemIndicator>
                  </Primitive.Item>
                </Fragment>
              ))}
            </Primitive.List>
          </Primitive.Popup>
        </Primitive.Positioner>
      </Primitive.Portal>
    </Primitive.Root>
  );
}
