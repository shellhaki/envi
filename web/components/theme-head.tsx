// Run during HTML parsing so the first paint already uses the saved theme,
// even when the framework bundles are still downloading.
const initTheme = `(function(){
  var root=document.documentElement, theme;
  try {
    theme=localStorage.getItem('envi_theme');
    root.dataset.sidebar=localStorage.getItem('envi_sidebar')||'expanded';
  } catch(e) {}
  var system=matchMedia('(prefers-color-scheme: dark)');
  function apply(value) {
    root.dataset.preference=value==='dark'||value==='light'?value:'system';
    root.dataset.theme=root.dataset.preference==='system'?(system.matches?'dark':'light'):value;
  }
  apply(theme);
  system.addEventListener('change',function(){ apply(root.dataset.preference); });
  window.addEventListener('storage',function(e){
    if(e.key==='envi_theme'||e.key===null) apply(e.newValue);
  });
})();`;

export default function ThemeHead() {
  return (
    <>
      <meta name="color-scheme" content="light dark" />
      <script dangerouslySetInnerHTML={{ __html: initTheme }} />
    </>
  );
}
