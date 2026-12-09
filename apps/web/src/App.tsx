import logo from "../../../docs/design-system/logo/sokra-mark.svg";

/**
 * Placeholder until the app skeleton (M1) adds the sidebar, routes and i18n.
 * It shows only the brand, which is not translated, so there are no message keys yet.
 */
export function App() {
  return (
    <main className="placeholder">
      <img src={logo} alt="" width={96} />
      <span className="wordmark">Sokra</span>
    </main>
  );
}
