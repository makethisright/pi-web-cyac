import { Button, Modal, Select } from "../cyac";
import { send } from "../socket";
import { useStore } from "../store";
import { THEMES, setBrand, setTheme, useBrand, useBrandInfo, useBrands, useTheme } from "../theme";
import { pad } from "./format";

function BrandPicker() {
  const brands = useBrands();
  const brand = useBrand();
  const theme = useTheme();
  if (brands.length <= 1) return null;
  return (
    <fieldset className="settings-modal__group">
      <legend className="settings-modal__label">
        <span>Theme</span>
        <span>{pad(brands.length)}</span>
      </legend>
      <div className="brand-choices" role="radiogroup" aria-label="Theme">
        {brands.map((b) => (
          <label key={b.id} className={`theme-choice${brand === b.id ? " theme-choice--on" : ""}`}>
            <input
              type="radio"
              name="brand"
              value={b.id}
              checked={brand === b.id}
              onChange={() => setBrand(b.id)}
            />
            <span className="theme-choice__swatch" data-brand={b.id} data-theme={theme} aria-hidden="true">
              <span />
            </span>
            <span className="theme-choice__text">
              <span className="theme-choice__name">{b.name}</span>
              <span className="theme-choice__hint">{b.wordmark}</span>
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function ModePicker() {
  const theme = useTheme();
  const info = useBrandInfo();
  return (
    <fieldset className="settings-modal__group">
      <legend className="settings-modal__label">
        <span>Mode</span>
        <span>{pad(THEMES.length)}</span>
      </legend>
      <div className="theme-choices" role="radiogroup" aria-label="Mode">
        {THEMES.map((t) => {
          const label = t.value === "dark" ? info.darkLabel : info.lightLabel;
          return (
            <label key={t.value} className={`theme-choice${theme === t.value ? " theme-choice--on" : ""}`}>
              <input
                type="radio"
                name="theme"
                value={t.value}
                checked={theme === t.value}
                onChange={() => setTheme(t.value)}
              />
              <span className="theme-choice__swatch" data-theme={t.value} aria-hidden="true">
                <span />
              </span>
              <span className="theme-choice__text">
                <span className="theme-choice__name">{label}</span>
                <span className="theme-choice__hint">{t.hint}</span>
              </span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

/** pi's default model: what new threads start with. Stored in pi's global settings, like /model in the TUI. */
function DefaultModelPicker() {
  const models = useStore((s) => s.models);
  const current = useStore((s) => s.defaultModel);
  const options = models.map((m) => ({ value: `${m.provider}/${m.id}`, label: m.name || m.id, code: m.provider }));
  const value = current ? `${current.provider}/${current.id}` : undefined;
  // A default without credentials any more still shows, so the picker doesn't look unset.
  if (current && !options.some((i) => i.value === value)) options.unshift({ value: value!, label: current.id, code: current.provider });
  if (options.length === 0) {
    return (
      <fieldset className="settings-modal__group">
        <legend className="settings-modal__label">
          <span>Default model</span>
          <span>{pad(models.length)}</span>
        </legend>
        <p className="settings-modal__hint">No models with credentials. Use /login in a thread first.</p>
      </fieldset>
    );
  }
  return (
    <div className="settings-modal__group">
      <Select
        label="Default model"
        code={pad(models.length)}
        options={options}
        value={value}
        placeholder="Not set"
        onChange={(v) => {
          const [provider, ...rest] = v.split("/");
          send({ type: "set_default_model", provider: provider!, modelId: rest.join("/") });
        }}
      />
    </div>
  );
}

export function SettingsModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const brands = useBrands();
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Settings"
      code="SYS / CFG"
      size={brands.length > 2 ? "m" : "s"}
      footer={
        <Button size="s" onClick={onClose} data-autofocus>
          Done
        </Button>
      }
    >
      <div className="settings-modal">
        <BrandPicker />
        <ModePicker />
        <DefaultModelPicker />
      </div>
    </Modal>
  );
}
