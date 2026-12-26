// Typed access to the cy-design-system bundle (window.Cy).
import type { ComponentType } from "react";
import "./globals";
import "cy-design-system/packages/cy/components/bundle.js";
import type * as T from "cy-design-system/packages/cy/components/index";

type WithClass<P> = P & { className?: string };

export interface CyComponents {
  Button: ComponentType<T.ButtonProps>;
  Field: ComponentType<T.FieldProps>;
  Tabs: ComponentType<T.TabsProps>;
  Panel: ComponentType<WithClass<T.PanelProps>>;
  Badge: ComponentType<WithClass<T.BadgeProps>>;
  Readout: ComponentType<T.ReadoutProps>;
  Loader: ComponentType<T.LoaderProps>;
  GlyphLoader: ComponentType<T.GlyphLoaderProps>;
  GridLoader: ComponentType<T.GridLoaderProps>;
  Message: ComponentType<WithClass<T.MessageProps>>;
  Thinking: ComponentType<WithClass<T.ThinkingProps>>;
  ToolCall: ComponentType<WithClass<T.ToolCallProps>>;
  CodeBlock: ComponentType<T.CodeBlockProps>;
  Composer: ComponentType<WithClass<T.ComposerProps>>;
  StatusBar: ComponentType<T.StatusBarProps>;
  Metric: ComponentType<T.MetricProps>;
  Menu: ComponentType<T.MenuProps>;
  InputGroup: ComponentType<T.InputGroupProps>;
  Input: ComponentType<T.InputProps>;
  Addon: ComponentType<T.AddonProps>;
  Checkbox: ComponentType<T.CheckboxProps>;
  Select: ComponentType<T.SelectProps>;
  ComboInput: ComponentType<T.ComboInputProps>;
  Modal: ComponentType<T.ModalProps>;
  Notice: ComponentType<T.NoticeProps>;
  Prose: ComponentType<T.ProseProps>;
  Slug: ComponentType<T.SlugProps>;
  TickStrip: ComponentType<T.TickStripProps>;
  Icon: ComponentType<T.IconProps>;
  Toggle: ComponentType<T.ToggleProps>;
  RadioGroup: ComponentType<T.RadioGroupProps>;
  Meter: ComponentType<T.MeterProps>;
  Slot: ComponentType<T.SlotProps>;
  SlotGrid: ComponentType<T.SlotGridProps>;
  Stepper: ComponentType<T.StepperProps>;
}

const Cy = window.Cy as CyComponents;

export const {
  Button,
  Field,
  Tabs,
  Panel,
  Badge,
  Readout,
  Loader,
  GlyphLoader,
  GridLoader,
  Message,
  Thinking,
  ToolCall,
  CodeBlock,
  Composer,
  StatusBar,
  Metric,
  Menu,
  InputGroup,
  Input,
  Addon,
  Checkbox,
  Select,
  ComboInput,
  Modal,
  Notice,
  Prose,
  Slug,
  TickStrip,
  Icon,
  Toggle,
  RadioGroup,
  Meter,
  Slot,
  SlotGrid,
  Stepper,
} = Cy;
