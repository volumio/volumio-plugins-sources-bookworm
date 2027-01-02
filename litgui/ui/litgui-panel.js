const t=globalThis,e=t.ShadowRoot&&(void 0===t.ShadyCSS||t.ShadyCSS.nativeShadow)&&"adoptedStyleSheets"in Document.prototype&&"replace"in CSSStyleSheet.prototype,i=Symbol(),s=new WeakMap;let o=class{constructor(t,e,s){if(this._$cssResult$=!0,s!==i)throw Error("CSSResult is not constructable. Use `unsafeCSS` or `css` instead.");this.cssText=t,this.t=e}get styleSheet(){let t=this.o;const i=this.t;if(e&&void 0===t){const e=void 0!==i&&1===i.length;e&&(t=s.get(i)),void 0===t&&((this.o=t=new CSSStyleSheet).replaceSync(this.cssText),e&&s.set(i,t))}return t}toString(){return this.cssText}};const a=(t,...e)=>{const s=1===t.length?t[0]:e.reduce((e,i,s)=>e+(t=>{if(!0===t._$cssResult$)return t.cssText;if("number"==typeof t)return t;throw Error("Value passed to 'css' function must be a 'css' function result: "+t+". Use 'unsafeCSS' to pass non-literal values, but take care to ensure page security.")})(i)+t[s+1],t[0]);return new o(s,t,i)},r=e?t=>t:t=>t instanceof CSSStyleSheet?(t=>{let e="";for(const i of t.cssRules)e+=i.cssText;return(t=>new o("string"==typeof t?t:t+"",void 0,i))(e)})(t):t,{is:n,defineProperty:l,getOwnPropertyDescriptor:c,getOwnPropertyNames:d,getOwnPropertySymbols:u,getPrototypeOf:h}=Object,p=globalThis,m=p.trustedTypes,v=m?m.emptyScript:"",g=p.reactiveElementPolyfillSupport,_=(t,e)=>t,b={toAttribute(t,e){switch(e){case Boolean:t=t?v:null;break;case Object:case Array:t=null==t?t:JSON.stringify(t)}return t},fromAttribute(t,e){let i=t;switch(e){case Boolean:i=null!==t;break;case Number:i=null===t?null:Number(t);break;case Object:case Array:try{i=JSON.parse(t)}catch(t){i=null}}return i}},y=(t,e)=>!n(t,e),f={attribute:!0,type:String,converter:b,reflect:!1,useDefault:!1,hasChanged:y};Symbol.metadata??=Symbol("metadata"),p.litPropertyMetadata??=new WeakMap;let w=class extends HTMLElement{static addInitializer(t){this._$Ei(),(this.l??=[]).push(t)}static get observedAttributes(){return this.finalize(),this._$Eh&&[...this._$Eh.keys()]}static createProperty(t,e=f){if(e.state&&(e.attribute=!1),this._$Ei(),this.prototype.hasOwnProperty(t)&&((e=Object.create(e)).wrapped=!0),this.elementProperties.set(t,e),!e.noAccessor){const i=Symbol(),s=this.getPropertyDescriptor(t,i,e);void 0!==s&&l(this.prototype,t,s)}}static getPropertyDescriptor(t,e,i){const{get:s,set:o}=c(this.prototype,t)??{get(){return this[e]},set(t){this[e]=t}};return{get:s,set(e){const a=s?.call(this);o?.call(this,e),this.requestUpdate(t,a,i)},configurable:!0,enumerable:!0}}static getPropertyOptions(t){return this.elementProperties.get(t)??f}static _$Ei(){if(this.hasOwnProperty(_("elementProperties")))return;const t=h(this);t.finalize(),void 0!==t.l&&(this.l=[...t.l]),this.elementProperties=new Map(t.elementProperties)}static finalize(){if(this.hasOwnProperty(_("finalized")))return;if(this.finalized=!0,this._$Ei(),this.hasOwnProperty(_("properties"))){const t=this.properties,e=[...d(t),...u(t)];for(const i of e)this.createProperty(i,t[i])}const t=this[Symbol.metadata];if(null!==t){const e=litPropertyMetadata.get(t);if(void 0!==e)for(const[t,i]of e)this.elementProperties.set(t,i)}this._$Eh=new Map;for(const[t,e]of this.elementProperties){const i=this._$Eu(t,e);void 0!==i&&this._$Eh.set(i,t)}this.elementStyles=this.finalizeStyles(this.styles)}static finalizeStyles(t){const e=[];if(Array.isArray(t)){const i=new Set(t.flat(1/0).reverse());for(const t of i)e.unshift(r(t))}else void 0!==t&&e.push(r(t));return e}static _$Eu(t,e){const i=e.attribute;return!1===i?void 0:"string"==typeof i?i:"string"==typeof t?t.toLowerCase():void 0}constructor(){super(),this._$Ep=void 0,this.isUpdatePending=!1,this.hasUpdated=!1,this._$Em=null,this._$Ev()}_$Ev(){this._$ES=new Promise(t=>this.enableUpdating=t),this._$AL=new Map,this._$E_(),this.requestUpdate(),this.constructor.l?.forEach(t=>t(this))}addController(t){(this._$EO??=new Set).add(t),void 0!==this.renderRoot&&this.isConnected&&t.hostConnected?.()}removeController(t){this._$EO?.delete(t)}_$E_(){const t=new Map,e=this.constructor.elementProperties;for(const i of e.keys())this.hasOwnProperty(i)&&(t.set(i,this[i]),delete this[i]);t.size>0&&(this._$Ep=t)}createRenderRoot(){const i=this.shadowRoot??this.attachShadow(this.constructor.shadowRootOptions);return((i,s)=>{if(e)i.adoptedStyleSheets=s.map(t=>t instanceof CSSStyleSheet?t:t.styleSheet);else for(const e of s){const s=document.createElement("style"),o=t.litNonce;void 0!==o&&s.setAttribute("nonce",o),s.textContent=e.cssText,i.appendChild(s)}})(i,this.constructor.elementStyles),i}connectedCallback(){this.renderRoot??=this.createRenderRoot(),this.enableUpdating(!0),this._$EO?.forEach(t=>t.hostConnected?.())}enableUpdating(t){}disconnectedCallback(){this._$EO?.forEach(t=>t.hostDisconnected?.())}attributeChangedCallback(t,e,i){this._$AK(t,i)}_$ET(t,e){const i=this.constructor.elementProperties.get(t),s=this.constructor._$Eu(t,i);if(void 0!==s&&!0===i.reflect){const o=(void 0!==i.converter?.toAttribute?i.converter:b).toAttribute(e,i.type);this._$Em=t,null==o?this.removeAttribute(s):this.setAttribute(s,o),this._$Em=null}}_$AK(t,e){const i=this.constructor,s=i._$Eh.get(t);if(void 0!==s&&this._$Em!==s){const t=i.getPropertyOptions(s),o="function"==typeof t.converter?{fromAttribute:t.converter}:void 0!==t.converter?.fromAttribute?t.converter:b;this._$Em=s;const a=o.fromAttribute(e,t.type);this[s]=a??this._$Ej?.get(s)??a,this._$Em=null}}requestUpdate(t,e,i,s=!1,o){if(void 0!==t){const a=this.constructor;if(!1===s&&(o=this[t]),i??=a.getPropertyOptions(t),!((i.hasChanged??y)(o,e)||i.useDefault&&i.reflect&&o===this._$Ej?.get(t)&&!this.hasAttribute(a._$Eu(t,i))))return;this.C(t,e,i)}!1===this.isUpdatePending&&(this._$ES=this._$EP())}C(t,e,{useDefault:i,reflect:s,wrapped:o},a){i&&!(this._$Ej??=new Map).has(t)&&(this._$Ej.set(t,a??e??this[t]),!0!==o||void 0!==a)||(this._$AL.has(t)||(this.hasUpdated||i||(e=void 0),this._$AL.set(t,e)),!0===s&&this._$Em!==t&&(this._$Eq??=new Set).add(t))}async _$EP(){this.isUpdatePending=!0;try{await this._$ES}catch(t){Promise.reject(t)}const t=this.scheduleUpdate();return null!=t&&await t,!this.isUpdatePending}scheduleUpdate(){return this.performUpdate()}performUpdate(){if(!this.isUpdatePending)return;if(!this.hasUpdated){if(this.renderRoot??=this.createRenderRoot(),this._$Ep){for(const[t,e]of this._$Ep)this[t]=e;this._$Ep=void 0}const t=this.constructor.elementProperties;if(t.size>0)for(const[e,i]of t){const{wrapped:t}=i,s=this[e];!0!==t||this._$AL.has(e)||void 0===s||this.C(e,void 0,i,s)}}let t=!1;const e=this._$AL;try{t=this.shouldUpdate(e),t?(this.willUpdate(e),this._$EO?.forEach(t=>t.hostUpdate?.()),this.update(e)):this._$EM()}catch(e){throw t=!1,this._$EM(),e}t&&this._$AE(e)}willUpdate(t){}_$AE(t){this._$EO?.forEach(t=>t.hostUpdated?.()),this.hasUpdated||(this.hasUpdated=!0,this.firstUpdated(t)),this.updated(t)}_$EM(){this._$AL=new Map,this.isUpdatePending=!1}get updateComplete(){return this.getUpdateComplete()}getUpdateComplete(){return this._$ES}shouldUpdate(t){return!0}update(t){this._$Eq&&=this._$Eq.forEach(t=>this._$ET(t,this[t])),this._$EM()}updated(t){}firstUpdated(t){}};w.elementStyles=[],w.shadowRootOptions={mode:"open"},w[_("elementProperties")]=new Map,w[_("finalized")]=new Map,g?.({ReactiveElement:w}),(p.reactiveElementVersions??=[]).push("2.1.2");const x=globalThis,k=t=>t,$=x.trustedTypes,S=$?$.createPolicy("lit-html",{createHTML:t=>t}):void 0,A="$lit$",C=`lit$${Math.random().toFixed(9).slice(2)}$`,T="?"+C,L=`<${T}>`,P=document,q=()=>P.createComment(""),E=t=>null===t||"object"!=typeof t&&"function"!=typeof t,I=Array.isArray,M="[ \t\n\f\r]",V=/<(?:(!--|\/[^a-zA-Z])|(\/?[a-zA-Z][^>\s]*)|(\/?$))/g,D=/-->/g,R=/>/g,U=RegExp(`>|${M}(?:([^\\s"'>=/]+)(${M}*=${M}*(?:[^ \t\n\f\r"'\`<>=]|("|')|))|$)`,"g"),z=/'/g,H=/"/g,O=/^(?:script|style|textarea|title)$/i,B=(t=>(e,...i)=>({_$litType$:t,strings:e,values:i}))(1),N=Symbol.for("lit-noChange"),j=Symbol.for("lit-nothing"),Q=new WeakMap,F=P.createTreeWalker(P,129);function G(t,e){if(!I(t)||!t.hasOwnProperty("raw"))throw Error("invalid template strings array");return void 0!==S?S.createHTML(e):e}class Z{constructor({strings:t,_$litType$:e},i){let s;this.parts=[];let o=0,a=0;const r=t.length-1,n=this.parts,[l,c]=((t,e)=>{const i=t.length-1,s=[];let o,a=2===e?"<svg>":3===e?"<math>":"",r=V;for(let e=0;e<i;e++){const i=t[e];let n,l,c=-1,d=0;for(;d<i.length&&(r.lastIndex=d,l=r.exec(i),null!==l);)d=r.lastIndex,r===V?"!--"===l[1]?r=D:void 0!==l[1]?r=R:void 0!==l[2]?(O.test(l[2])&&(o=RegExp("</"+l[2],"g")),r=U):void 0!==l[3]&&(r=U):r===U?">"===l[0]?(r=o??V,c=-1):void 0===l[1]?c=-2:(c=r.lastIndex-l[2].length,n=l[1],r=void 0===l[3]?U:'"'===l[3]?H:z):r===H||r===z?r=U:r===D||r===R?r=V:(r=U,o=void 0);const u=r===U&&t[e+1].startsWith("/>")?" ":"";a+=r===V?i+L:c>=0?(s.push(n),i.slice(0,c)+A+i.slice(c)+C+u):i+C+(-2===c?e:u)}return[G(t,a+(t[i]||"<?>")+(2===e?"</svg>":3===e?"</math>":"")),s]})(t,e);if(this.el=Z.createElement(l,i),F.currentNode=this.el.content,2===e||3===e){const t=this.el.content.firstChild;t.replaceWith(...t.childNodes)}for(;null!==(s=F.nextNode())&&n.length<r;){if(1===s.nodeType){if(s.hasAttributes())for(const t of s.getAttributeNames())if(t.endsWith(A)){const e=c[a++],i=s.getAttribute(t).split(C),r=/([.?@])?(.*)/.exec(e);n.push({type:1,index:o,name:r[2],strings:i,ctor:"."===r[1]?J:"?"===r[1]?tt:"@"===r[1]?et:X}),s.removeAttribute(t)}else t.startsWith(C)&&(n.push({type:6,index:o}),s.removeAttribute(t));if(O.test(s.tagName)){const t=s.textContent.split(C),e=t.length-1;if(e>0){s.textContent=$?$.emptyScript:"";for(let i=0;i<e;i++)s.append(t[i],q()),F.nextNode(),n.push({type:2,index:++o});s.append(t[e],q())}}}else if(8===s.nodeType)if(s.data===T)n.push({type:2,index:o});else{let t=-1;for(;-1!==(t=s.data.indexOf(C,t+1));)n.push({type:7,index:o}),t+=C.length-1}o++}}static createElement(t,e){const i=P.createElement("template");return i.innerHTML=t,i}}function W(t,e,i=t,s){if(e===N)return e;let o=void 0!==s?i._$Co?.[s]:i._$Cl;const a=E(e)?void 0:e._$litDirective$;return o?.constructor!==a&&(o?._$AO?.(!1),void 0===a?o=void 0:(o=new a(t),o._$AT(t,i,s)),void 0!==s?(i._$Co??=[])[s]=o:i._$Cl=o),void 0!==o&&(e=W(t,o._$AS(t,e.values),o,s)),e}class K{constructor(t,e){this._$AV=[],this._$AN=void 0,this._$AD=t,this._$AM=e}get parentNode(){return this._$AM.parentNode}get _$AU(){return this._$AM._$AU}u(t){const{el:{content:e},parts:i}=this._$AD,s=(t?.creationScope??P).importNode(e,!0);F.currentNode=s;let o=F.nextNode(),a=0,r=0,n=i[0];for(;void 0!==n;){if(a===n.index){let e;2===n.type?e=new Y(o,o.nextSibling,this,t):1===n.type?e=new n.ctor(o,n.name,n.strings,this,t):6===n.type&&(e=new it(o,this,t)),this._$AV.push(e),n=i[++r]}a!==n?.index&&(o=F.nextNode(),a++)}return F.currentNode=P,s}p(t){let e=0;for(const i of this._$AV)void 0!==i&&(void 0!==i.strings?(i._$AI(t,i,e),e+=i.strings.length-2):i._$AI(t[e])),e++}}class Y{get _$AU(){return this._$AM?._$AU??this._$Cv}constructor(t,e,i,s){this.type=2,this._$AH=j,this._$AN=void 0,this._$AA=t,this._$AB=e,this._$AM=i,this.options=s,this._$Cv=s?.isConnected??!0}get parentNode(){let t=this._$AA.parentNode;const e=this._$AM;return void 0!==e&&11===t?.nodeType&&(t=e.parentNode),t}get startNode(){return this._$AA}get endNode(){return this._$AB}_$AI(t,e=this){t=W(this,t,e),E(t)?t===j||null==t||""===t?(this._$AH!==j&&this._$AR(),this._$AH=j):t!==this._$AH&&t!==N&&this._(t):void 0!==t._$litType$?this.$(t):void 0!==t.nodeType?this.T(t):(t=>I(t)||"function"==typeof t?.[Symbol.iterator])(t)?this.k(t):this._(t)}O(t){return this._$AA.parentNode.insertBefore(t,this._$AB)}T(t){this._$AH!==t&&(this._$AR(),this._$AH=this.O(t))}_(t){this._$AH!==j&&E(this._$AH)?this._$AA.nextSibling.data=t:this.T(P.createTextNode(t)),this._$AH=t}$(t){const{values:e,_$litType$:i}=t,s="number"==typeof i?this._$AC(t):(void 0===i.el&&(i.el=Z.createElement(G(i.h,i.h[0]),this.options)),i);if(this._$AH?._$AD===s)this._$AH.p(e);else{const t=new K(s,this),i=t.u(this.options);t.p(e),this.T(i),this._$AH=t}}_$AC(t){let e=Q.get(t.strings);return void 0===e&&Q.set(t.strings,e=new Z(t)),e}k(t){I(this._$AH)||(this._$AH=[],this._$AR());const e=this._$AH;let i,s=0;for(const o of t)s===e.length?e.push(i=new Y(this.O(q()),this.O(q()),this,this.options)):i=e[s],i._$AI(o),s++;s<e.length&&(this._$AR(i&&i._$AB.nextSibling,s),e.length=s)}_$AR(t=this._$AA.nextSibling,e){for(this._$AP?.(!1,!0,e);t!==this._$AB;){const e=k(t).nextSibling;k(t).remove(),t=e}}setConnected(t){void 0===this._$AM&&(this._$Cv=t,this._$AP?.(t))}}class X{get tagName(){return this.element.tagName}get _$AU(){return this._$AM._$AU}constructor(t,e,i,s,o){this.type=1,this._$AH=j,this._$AN=void 0,this.element=t,this.name=e,this._$AM=s,this.options=o,i.length>2||""!==i[0]||""!==i[1]?(this._$AH=Array(i.length-1).fill(new String),this.strings=i):this._$AH=j}_$AI(t,e=this,i,s){const o=this.strings;let a=!1;if(void 0===o)t=W(this,t,e,0),a=!E(t)||t!==this._$AH&&t!==N,a&&(this._$AH=t);else{const s=t;let r,n;for(t=o[0],r=0;r<o.length-1;r++)n=W(this,s[i+r],e,r),n===N&&(n=this._$AH[r]),a||=!E(n)||n!==this._$AH[r],n===j?t=j:t!==j&&(t+=(n??"")+o[r+1]),this._$AH[r]=n}a&&!s&&this.j(t)}j(t){t===j?this.element.removeAttribute(this.name):this.element.setAttribute(this.name,t??"")}}class J extends X{constructor(){super(...arguments),this.type=3}j(t){this.element[this.name]=t===j?void 0:t}}class tt extends X{constructor(){super(...arguments),this.type=4}j(t){this.element.toggleAttribute(this.name,!!t&&t!==j)}}class et extends X{constructor(t,e,i,s,o){super(t,e,i,s,o),this.type=5}_$AI(t,e=this){if((t=W(this,t,e,0)??j)===N)return;const i=this._$AH,s=t===j&&i!==j||t.capture!==i.capture||t.once!==i.once||t.passive!==i.passive,o=t!==j&&(i===j||s);s&&this.element.removeEventListener(this.name,this,i),o&&this.element.addEventListener(this.name,this,t),this._$AH=t}handleEvent(t){"function"==typeof this._$AH?this._$AH.call(this.options?.host??this.element,t):this._$AH.handleEvent(t)}}class it{constructor(t,e,i){this.element=t,this.type=6,this._$AN=void 0,this._$AM=e,this.options=i}get _$AU(){return this._$AM._$AU}_$AI(t){W(this,t)}}const st={I:Y},ot=x.litHtmlPolyfillSupport;ot?.(Z,Y),(x.litHtmlVersions??=[]).push("3.3.2");const at=globalThis;let rt=class extends w{constructor(){super(...arguments),this.renderOptions={host:this},this._$Do=void 0}createRenderRoot(){const t=super.createRenderRoot();return this.renderOptions.renderBefore??=t.firstChild,t}update(t){const e=this.render();this.hasUpdated||(this.renderOptions.isConnected=this.isConnected),super.update(t),this._$Do=((t,e,i)=>{const s=i?.renderBefore??e;let o=s._$litPart$;if(void 0===o){const t=i?.renderBefore??null;s._$litPart$=o=new Y(e.insertBefore(q(),t),t,void 0,i??{})}return o._$AI(t),o})(e,this.renderRoot,this.renderOptions)}connectedCallback(){super.connectedCallback(),this._$Do?.setConnected(!0)}disconnectedCallback(){super.disconnectedCallback(),this._$Do?.setConnected(!1)}render(){return N}};rt._$litElement$=!0,rt.finalized=!0,at.litElementHydrateSupport?.({LitElement:rt});const nt=at.litElementPolyfillSupport;nt?.({LitElement:rt}),(at.litElementVersions??=[]).push("4.2.2");const lt=a`
  /* ── Quality tier colors ──────────────────────────────────── */
  :host {
    --volumio-quality-hires: #D4A017;
    --volumio-quality-hires-bg: rgba(212, 160, 23, 0.12);
    --volumio-quality-lossless: #00ACC1;
    --volumio-quality-lossless-bg: rgba(0, 172, 193, 0.12);
    --volumio-quality-lossy: #9E9E9E;
    --volumio-quality-lossy-bg: rgba(158, 158, 158, 0.08);
    --volumio-quality-basic: #616161;
    --volumio-quality-stream: #42A5F5;
    --volumio-quality-stream-bg: rgba(66, 165, 245, 0.12);

    /* ── Layout dimensions ────────────────────────────────── */
    --volumio-nav-width-pinned: 240px;
    --volumio-nav-width-collapsed: 56px;
    --volumio-queue-width: 320px;
    --volumio-topbar-height: 48px;
    --volumio-breadcrumb-height: 32px;
    --volumio-player-bar-height: 80px;

    /* ── Spacing scale (4px grid) ─────────────────────────── */
    --volumio-space-xs: 4px;
    --volumio-space-sm: 8px;
    --volumio-space-md: 16px;
    --volumio-space-lg: 24px;
    --volumio-space-xl: 32px;
    --volumio-space-xxl: 48px;

    /* ── Now Playing ──────────────────────────────────────── */
    --volumio-now-playing-bg: var(--primary-background-color, #000000);
  }

  /* ── Reduced motion ─────────────────────────────────────── */
  @media (prefers-reduced-motion: reduce) {
    *,
    *::before,
    *::after {
      animation-duration: 0.01ms !important;
      transition-duration: 0.01ms !important;
    }
  }

  /* ── Focus indicators (accessibility) ───────────────────── */
  :focus-visible {
    outline: 2px solid var(--primary-color, #03a9f4);
    outline-offset: 2px;
  }

  /* ── Common utility classes ─────────────────────────────── */
  .ellipsis {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
`,ct=new Set(["flac","alac","wav","aiff","ape","wv","wavpack","dsf","dff","dsd"]),dt=new Set(["mp3","ogg","aac","opus","vorbis","wma","m4a"]),ut=new Set(["qobuz","tidal","spotify","spop","pandora","youtube","youtube2","webradio","mpd","upnp","airplay","snapcast","bluetooth"]);function ht({trackType:t,samplerate:e,bitdepth:i,bitrate:s,isStream:o}){const a=(r=t)?String(r).trim().toLowerCase().replace(/\s+/g,""):"";var r;const n=function(t){if(null==t)return null;if("number"==typeof t)return t;const e=String(t).trim().toLowerCase().match(/([\d.]+)/);if(!e)return null;const i=parseFloat(e[1]);return i>1e3?i/1e3:i}(e),l=function(t){if(null==t)return null;if("number"==typeof t)return t;const e=String(t).trim().match(/(\d+)/);return e?parseInt(e[1],10):null}(i),c=function(t){if(null==t)return null;if("number"==typeof t)return t;const e=String(t).trim().match(/([\d.]+)/);return e?parseFloat(e[1]):null}(s),d=ut.has(a)?"":a,u=ct.has(d),h=dt.has(d);if(o){return pt("stream",d?`${d.toUpperCase()}${c?` ${Math.round(c)}`:""}`:"STREAM","STREAM","var(--volumio-quality-stream)","var(--volumio-quality-stream-bg, rgba(66, 165, 245, 0.12))")}if(u&&(null!=l&&l>16||null!=n&&n>44.1))return pt("hires",bt(d,l,n),"HI-RES","var(--volumio-quality-hires)","var(--volumio-quality-hires-bg, rgba(212, 160, 23, 0.12))");if(u)return pt("lossless",bt(d,l,n),"LOSSLESS","var(--volumio-quality-lossless)","var(--volumio-quality-lossless-bg, rgba(0, 172, 193, 0.12))");if(!h&&(null!=l||null!=n)){if(null!=l&&l>16||null!=n&&n>44.1){return pt("hires",bt(d||"HI-RES",l,n),"HI-RES","var(--volumio-quality-hires)","var(--volumio-quality-hires-bg, rgba(212, 160, 23, 0.12))")}return pt("lossless",bt(d||"LOSSLESS",l,n),"LOSSLESS","var(--volumio-quality-lossless)","var(--volumio-quality-lossless-bg, rgba(0, 172, 193, 0.12))")}if(h){if(null!=c&&c<256)return pt("basic",`${d.toUpperCase()} ${Math.round(c)}`,"BASIC","var(--volumio-quality-basic, #616161)","rgba(97, 97, 97, 0.08)");return pt("high",d?`${d.toUpperCase()}${c?` ${Math.round(c)}`:""}`:"HIGH","HIGH","var(--volumio-quality-lossy)","var(--volumio-quality-lossy-bg, rgba(158, 158, 158, 0.08))")}return d&&null!=c?c<256?pt("basic",`${Math.round(c)} kbps`,"BASIC","var(--volumio-quality-basic, #616161)","rgba(97, 97, 97, 0.08)"):pt("high",`${Math.round(c)} kbps`,"HIGH","var(--volumio-quality-lossy)","var(--volumio-quality-lossy-bg, rgba(158, 158, 158, 0.08))"):pt("unknown","","","var(--secondary-text-color)","transparent")}function pt(t,e,i,s,o){return{tier:t,label:e,tierLabel:i,color:s,colorBg:o}}const mt=new Set(["qobuz","tidal"]),vt=new Set(["spotify","spop","youtube","youtube2","ytmusic"]),gt=new Set(["webradio","pandora"]);function _t(t){const e=t.trackType||t.tracktype,i=e?String(e).trim().toLowerCase():"",s=ut.has(i);if(null!=t.samplerate||null!=t.bitdepth||null!=t.bitrate||e&&!s)return ht({trackType:e,samplerate:t.samplerate,bitdepth:t.bitdepth,bitrate:t.bitrate,isStream:!1});const o=(t.uri||"").toLowerCase(),a=(t.service||(s?i:"")).toLowerCase();let r="";const n=o.match(/\.([a-z0-9]+)(?:[?#]|$)/);if(n){const t=n[1];["flac","alac","wav","aiff","aif","ape","wv","dsf","dff","dsd"].includes(t)||["mp3","ogg","opus","aac","wma"].includes(t)?r=t:"m4a"===t&&(r="aac")}return r||(mt.has(a)?r="flac":vt.has(a)&&(r="ogg")),ht({trackType:r,samplerate:null,bitdepth:null,bitrate:null,isStream:gt.has(a)})}function bt(t,e,i){const s=t.toUpperCase();return e&&i?`${s} ${e}/${i}`:e?`${s} ${e}-bit`:i?`${s} ${i}kHz`:s}function yt(t){if(!t||t<=0)return"0:00";const e=Math.floor(t),i=Math.floor(e/3600),s=Math.floor(e%3600/60),o=e%60;return i>0?`${i}:${s.toString().padStart(2,"0")}:${o.toString().padStart(2,"0")}`:`${s}:${o.toString().padStart(2,"0")}`}function ft(t){const e=(new TextEncoder).encode(t);let i="";for(let t=0;t<e.length;t++)i+=String.fromCharCode(e[t]);return btoa(i).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"")}const wt=/^\/api\/volumio_ws\/art\?entry=[^&]+&path=[A-Za-z0-9_-]*$/;function xt(t,e,i){if(!t)return"";if(/\s/.test(t))return"";if(/^[a-z][a-z0-9+.-]*:/i.test(t)&&!/^https?:\/\//i.test(t))return"";if(wt.test(t))return t;if(/^https:\/\//i.test(t))return t;if(/^http:\/\//i.test(t)){if(i&&e&&t.startsWith(e)){const s=t.substring(e.length);return`/api/volumio_ws/art?entry=${encodeURIComponent(i)}&path=${ft(s)}`}return t}return i?`/api/volumio_ws/art?entry=${encodeURIComponent(i)}&path=${ft(t)}`:e&&!/^https?:\/\//i.test(e)?"":e?`${e}${t}`:t}function kt(t,e){return e&&t.albumArt.startsWith("/api/media_player_proxy/")?t.albumArt:xt(t.albumArt||("off"===t.state?"":t.rawAlbumart),"",e)}const $t={unknown:"Your player didn't answer. Check what's playing.",plugin_outdated:"Update the LitGUI plugin on your player",refused:"Your player didn't accept that."};function St(t,e=""){try{const i=localStorage.getItem(t);return null==i?e:i}catch{return e}}function At(t,e){try{return localStorage.setItem(t,e),!0}catch{return!1}}function Ct(t){try{return localStorage.removeItem(t),!0}catch{return!1}}const Tt="volumio-selected-device";function Lt(t){try{t?localStorage.setItem(Tt,t):localStorage.removeItem(Tt)}catch{}}class Pt{constructor(){this._hass=null,this._panel=null,this._devices=[],this._activeDevice=null,this._entityId=null,this._configEntryId=null,this._sensorBase=null,this._queueUnsub=null,this._lastState=null,this._stateListeners=new Set,this._queueListeners=new Set,this._devicesListeners=new Set,this._initInFlight=null}connect({hass:t,panel:e}){this._hass=t,this._panel=e,this._initInFlight=this._initDevices()}updateHass(t,e){this._hass=t,void 0!==e&&(this._panel=e);const i=this._normalize();(function(t,e){if(!t||!e)return!0;const i=Object.keys(e).filter(t=>"_raw"!==t);return i.some(i=>t[i]!==e[i])})(this._lastState,i)&&(this._lastState=i,this._fireState(i))}disconnect(){this._unsubscribeQueue(),this._stateListeners.clear(),this._queueListeners.clear(),this._devicesListeners.clear()}getState(){return this._normalize()}getVolumioUrl(){return this._activeDevice?.volumio_url||""}getSensorValue(t){return this.getState()[t]||null}get ready(){return!(!this._entityId||!this._configEntryId)}get entityId(){return this._entityId}getDevices(){return this._devices.slice()}getActiveDeviceId(){return this._configEntryId}getActiveDevice(){return this._activeDevice}async setDevice(t){const e=this._devices.find(e=>e.config_entry_id===t);if(!e)return void console.warn("[ha-adapter] setDevice: unknown device",t);if(e.config_entry_id===this._configEntryId)return;Lt(e.config_entry_id),this._unsubscribeQueue(),this._applyDevice(e),this._lastState=null,this._fireDevices();const i=this._normalize();this._lastState=i,this._fireState(i),await this._subscribeQueue()}async refreshDevices(){this._configEntryId;await this._initDevices(),this._configEntryId}onDevicesChange(t){this._devicesListeners.add(t)}offDevicesChange(t){this._devicesListeners.delete(t)}async call(t,e={}){if(!this._hass||!this._configEntryId)throw new Error(`Adapter not ready: call(${t})`);return await this._hass.connection.sendMessagePromise({type:"call_service",domain:"volumio_ws",service:t,service_data:{config_entry_id:this._configEntryId,...e},return_response:!0})}async callMethod(t,e,i){return console.warn(`[ha-adapter] callMethod not supported in HA mode (${e}/${i})`),{response:{success:!1,command:"callMethod",error:"not_supported_in_ha"}}}async play(){await this._mediaPlayerCall("media_play")}async pause(){await this._mediaPlayerCall("media_pause")}async playPause(){"playing"===this.getState().state?await this.pause():await this.play()}async stop(){await this._mediaPlayerCall("media_stop")}async next(){await this._mediaPlayerCall("media_next_track")}async prev(){await this._mediaPlayerCall("media_previous_track")}async seek(t){await this._mediaPlayerCall("media_seek",{seek_position:t})}async setVolume(t){this.getState().volumeEnabled&&await this._mediaPlayerCall("set_volume_level",{volume_level:t/100})}async mute(t){this.getState().volumeEnabled&&await this._mediaPlayerCall("volume_mute",{is_volume_muted:t})}async toggleMute(){const t=this.getState();await this.mute(!t.muted)}async setShuffle(t){await this._mediaPlayerCall("shuffle_set",{shuffle:t})}async setRepeat(t){await this._mediaPlayerCall("repeat_set",{repeat:t})}onQueueChange(t){this._queueListeners.add(t)}offQueueChange(t){this._queueListeners.delete(t)}onStateChange(t){this._stateListeners.add(t)}offStateChange(t){this._stateListeners.delete(t)}async _fetchPluginEndpoint(t,e){if(!this._configEntryId)return null;try{const i=await this.call("plugin_endpoint",{endpoint:t,data:e}),s=i?.response;return s&&!1!==s.success?s.data:null}catch{return null}}async fetchArtistBio(t){if(!t)return null;const e=await this._fetchPluginEndpoint("metavolumio",{mode:"storyArtist",artist:t});return e&&!1!==e.success&&e.value&&"string"==typeof e.value?e.value:null}async fetchSimilarArtists(t){if(!t)return[];const e=await this._fetchPluginEndpoint("getSimilarArtists",{artist:t});return Array.isArray(e)?e:[]}async fetchAlbumStory(t,e){if(!t||!e)return null;const i=await this._fetchPluginEndpoint("metavolumio",{mode:"storyAlbum",artist:t,album:e});return i&&!1!==i.success&&i.value&&"string"==typeof i.value?i.value:null}async fetchAlbumCredits(t,e){if(!t||!e)return[];const i=await this._fetchPluginEndpoint("metavolumio",{mode:"creditsAlbum",artist:t,album:e});return i&&!1!==i.success&&Array.isArray(i.value)?i.value:[]}async fetchCloudStatus(){return null}async submitPairCode(t){return null}_normalize(){return function(t,e,i){if(!t)return{state:"unavailable",title:"",artist:"",album:"",albumArt:"",duration:0,position:0,positionUpdatedAt:"",volume:0,muted:!1,shuffle:!1,repeat:"off",source:"",uri:"",queuePosition:-1,volumeEnabled:!1,bitrate:null,_raw:{}};const s=t.attributes||{},o=s.supported_features||0,a={};if(e&&i){const t={trackType:"track_type",samplerate:"sample_rate",bitdepth:"bit_depth",channels:"channels"};for(const[s,o]of Object.entries(t)){const t=`sensor.${e}_${o}`,r=i.states?.[t];a[s]="unknown"!==r?.state&&"unavailable"!==r?.state?r.state:null}}return{state:t.state||"unavailable",title:s.media_title||"",artist:s.media_artist||"",album:s.media_album_name||"",albumArt:s.entity_picture||"",rawAlbumart:s.albumart||"",duration:s.media_duration||0,position:s.media_position||0,positionUpdatedAt:s.media_position_updated_at||"",volume:null!=s.volume_level?Math.round(100*s.volume_level):0,muted:s.is_volume_muted||!1,shuffle:s.shuffle||!1,repeat:s.repeat||"off",source:s.source||"",uri:s.uri||"",queuePosition:s.queue_position??-1,volumeEnabled:!!(4&o),bitrate:s.bitrate||null,trackType:a.trackType||null,samplerate:a.samplerate||null,bitdepth:a.bitdepth||null,channels:a.channels||null,_raw:s}}(this._entityId?this._hass?.states?.[this._entityId]:null,this._sensorBase,this._hass)}_applyDevice(t){if(!t)return this._activeDevice=null,this._configEntryId=null,this._entityId=null,void(this._sensorBase=null);this._activeDevice=t,this._configEntryId=t.config_entry_id,this._entityId=t.entity_id||null,this._sensorBase=t.entity_id?t.entity_id.replace("media_player.",""):null}async _initDevices(){if(!this._hass)return;let t=[];try{const e=await this._hass.connection.sendMessagePromise({type:"volumio_ws/list_devices"});t=Array.isArray(e?.devices)?e.devices:[]}catch(t){return console.error("[ha-adapter] list_devices failed:",t),this._devices=[],this._applyDevice(null),void this._fireDevices()}this._devices=t;const e=function(){try{return localStorage.getItem(Tt)}catch{return null}}();let i=t.find(t=>t.config_entry_id===e);!i&&t.length>0&&(i=t[0]),e&&!t.some(t=>t.config_entry_id===e)&&Lt(null);const s=this._configEntryId;this._applyDevice(i||null),this._configEntryId!==s&&(this._unsubscribeQueue(),this._configEntryId&&await this._subscribeQueue());const o=this._normalize();this._lastState=o,this._fireState(o),this._fireDevices()}async _subscribeQueue(){if(this._queueUnsub||!this._hass||!this._configEntryId)return;const t=this._configEntryId;try{this._queueUnsub=await this._hass.connection.subscribeMessage(t=>{t.queue&&this._notifyQueue([...t.queue])},{type:"volumio_ws/subscribe_queue",config_entry_id:t})}catch(t){console.warn("[ha-adapter] Queue subscription failed:",t)}try{const t=await this.call("queue_get");t?.response?.queue&&this._notifyQueue([...t.response.queue])}catch{}}_unsubscribeQueue(){this._queueUnsub&&("function"==typeof this._queueUnsub&&this._queueUnsub(),this._queueUnsub=null)}_notifyQueue(t){for(const e of this._queueListeners)try{e(t)}catch(t){console.error("[ha-adapter] Queue listener error:",t)}}_fireState(t){for(const e of this._stateListeners)try{e(t)}catch(t){console.error("[ha-adapter] State listener error:",t)}}_fireDevices(){const t={devices:this._devices.slice(),activeId:this._configEntryId};for(const e of this._devicesListeners)try{e(t)}catch(t){console.error("[ha-adapter] Devices listener error:",t)}}async _mediaPlayerCall(t,e={}){if(!this._hass||!this._entityId)throw new Error(`Adapter not ready: media_player.${t}`);return await this._hass.callService("media_player",t,{entity_id:this._entityId,...e})}}const qt=t=>"stop"===t?.status&&!t.title&&!t.uri&&!t.volatile,Et=t=>!!t&&!t.volatile&&!t.disableUiControls,It={status:"stop",position:0,title:"",artist:"",album:"",albumart:"",uri:"",duration:0,seek:0,trackType:"",samplerate:"",bitdepth:"",channels:""};function Mt(t,...e){if(!function(t){return t instanceof Uint8Array||ArrayBuffer.isView(t)&&"Uint8Array"===t.constructor.name}(t))throw new Error("Uint8Array expected");if(e.length>0&&!e.includes(t.length))throw new Error("Uint8Array expected of length "+e+", got length="+t.length)}function Vt(t,e=!0){if(t.destroyed)throw new Error("Hash instance has been destroyed");if(e&&t.finished)throw new Error("Hash#digest() has already been called")}function Dt(...t){for(let e=0;e<t.length;e++)t[e].fill(0)}function Rt(t){return new DataView(t.buffer,t.byteOffset,t.byteLength)}function Ut(t,e){return t<<32-e|t>>>e}function zt(t){return"string"==typeof t&&(t=function(t){if("string"!=typeof t)throw new Error("string expected");return new Uint8Array((new TextEncoder).encode(t))}(t)),Mt(t),t}class Ht{}function Ot(t){const e=e=>t().update(zt(e)).digest(),i=t();return e.outputLen=i.outputLen,e.blockLen=i.blockLen,e.create=()=>t(),e}function Bt(t,e,i){return t&e^~t&i}function Nt(t,e,i){return t&e^t&i^e&i}class jt extends Ht{constructor(t,e,i,s){super(),this.finished=!1,this.length=0,this.pos=0,this.destroyed=!1,this.blockLen=t,this.outputLen=e,this.padOffset=i,this.isLE=s,this.buffer=new Uint8Array(t),this.view=Rt(this.buffer)}update(t){Vt(this),Mt(t=zt(t));const{view:e,buffer:i,blockLen:s}=this,o=t.length;for(let a=0;a<o;){const r=Math.min(s-this.pos,o-a);if(r===s){const e=Rt(t);for(;s<=o-a;a+=s)this.process(e,a);continue}i.set(t.subarray(a,a+r),this.pos),this.pos+=r,a+=r,this.pos===s&&(this.process(e,0),this.pos=0)}return this.length+=t.length,this.roundClean(),this}digestInto(t){Vt(this),function(t,e){Mt(t);const i=e.outputLen;if(t.length<i)throw new Error("digestInto() expects output buffer of length at least "+i)}(t,this),this.finished=!0;const{buffer:e,view:i,blockLen:s,isLE:o}=this;let{pos:a}=this;e[a++]=128,Dt(this.buffer.subarray(a)),this.padOffset>s-a&&(this.process(i,0),a=0);for(let t=a;t<s;t++)e[t]=0;!function(t,e,i,s){if("function"==typeof t.setBigUint64)return t.setBigUint64(e,i,s);const o=BigInt(32),a=BigInt(4294967295),r=Number(i>>o&a),n=Number(i&a),l=s?4:0,c=s?0:4;t.setUint32(e+l,r,s),t.setUint32(e+c,n,s)}(i,s-8,BigInt(8*this.length),o),this.process(i,0);const r=Rt(t),n=this.outputLen;if(n%4)throw new Error("_sha2: outputLen should be aligned to 32bit");const l=n/4,c=this.get();if(l>c.length)throw new Error("_sha2: outputLen bigger than state");for(let t=0;t<l;t++)r.setUint32(4*t,c[t],o)}digest(){const{buffer:t,outputLen:e}=this;this.digestInto(t);const i=t.slice(0,e);return this.destroy(),i}_cloneInto(t){t||(t=new this.constructor),t.set(...this.get());const{blockLen:e,buffer:i,length:s,finished:o,destroyed:a,pos:r}=this;return t.destroyed=a,t.finished=o,t.length=s,t.pos=r,s%e&&t.buffer.set(i),t}clone(){return this._cloneInto()}}const Qt=Uint32Array.from([1779033703,3144134277,1013904242,2773480762,1359893119,2600822924,528734635,1541459225]),Ft=Uint32Array.from([1116352408,1899447441,3049323471,3921009573,961987163,1508970993,2453635748,2870763221,3624381080,310598401,607225278,1426881987,1925078388,2162078206,2614888103,3248222580,3835390401,4022224774,264347078,604807628,770255983,1249150122,1555081692,1996064986,2554220882,2821834349,2952996808,3210313671,3336571891,3584528711,113926993,338241895,666307205,773529912,1294757372,1396182291,1695183700,1986661051,2177026350,2456956037,2730485921,2820302411,3259730800,3345764771,3516065817,3600352804,4094571909,275423344,430227734,506948616,659060556,883997877,958139571,1322822218,1537002063,1747873779,1955562222,2024104815,2227730452,2361852424,2428436474,2756734187,3204031479,3329325298]),Gt=new Uint32Array(64);class Zt extends jt{constructor(t=32){super(64,t,8,!1),this.A=0|Qt[0],this.B=0|Qt[1],this.C=0|Qt[2],this.D=0|Qt[3],this.E=0|Qt[4],this.F=0|Qt[5],this.G=0|Qt[6],this.H=0|Qt[7]}get(){const{A:t,B:e,C:i,D:s,E:o,F:a,G:r,H:n}=this;return[t,e,i,s,o,a,r,n]}set(t,e,i,s,o,a,r,n){this.A=0|t,this.B=0|e,this.C=0|i,this.D=0|s,this.E=0|o,this.F=0|a,this.G=0|r,this.H=0|n}process(t,e){for(let i=0;i<16;i++,e+=4)Gt[i]=t.getUint32(e,!1);for(let t=16;t<64;t++){const e=Gt[t-15],i=Gt[t-2],s=Ut(e,7)^Ut(e,18)^e>>>3,o=Ut(i,17)^Ut(i,19)^i>>>10;Gt[t]=o+Gt[t-7]+s+Gt[t-16]|0}let{A:i,B:s,C:o,D:a,E:r,F:n,G:l,H:c}=this;for(let t=0;t<64;t++){const e=c+(Ut(r,6)^Ut(r,11)^Ut(r,25))+Bt(r,n,l)+Ft[t]+Gt[t]|0,d=(Ut(i,2)^Ut(i,13)^Ut(i,22))+Nt(i,s,o)|0;c=l,l=n,n=r,r=a+e|0,a=o,o=s,s=i,i=e+d|0}i=i+this.A|0,s=s+this.B|0,o=o+this.C|0,a=a+this.D|0,r=r+this.E|0,n=n+this.F|0,l=l+this.G|0,c=c+this.H|0,this.set(i,s,o,a,r,n,l,c)}roundClean(){Dt(Gt)}destroy(){this.set(0,0,0,0,0,0,0,0),Dt(this.buffer)}}const Wt=Ot(()=>new Zt),Kt=256,Yt=t=>BigInt("0x"+Array.from(t,t=>t.toString(16).padStart(2,"0")).join(""));function Xt(t,e){const i=new Uint8Array(e.length+4);let s;return i.set(e),t.map((t,o)=>(o%32==0&&(i[e.length+3]=o/32,s=Wt(i)),t^s[o%32]))}function Jt(t,e){const i=(t=>Uint8Array.from(atob(t),t=>t.charCodeAt(0)))(e);if(i.length!==Kt||i[0]<128)throw new Error("sealCode: not a pairing key");const s=(new TextEncoder).encode(t.replace(/[^A-Za-z0-9]/g,"").slice(0,33)),o=new Uint8Array(223);o.set(Wt(new Uint8Array)),o[o.length-s.length-1]=1,o.set(s,o.length-s.length);const a=crypto.getRandomValues(new Uint8Array(32)),r=Xt(o,a),n=Yt([0,...Xt(a,r),...r]),l=Yt(i);let c=n;for(let t=0;t<16;t++)c=c*c%l;c=c*n%l;const d=c.toString(16).padStart(512,"0");return u=Uint8Array.from({length:Kt},(t,e)=>parseInt(d.slice(2*e,2*e+2),16)),btoa(String.fromCharCode(...u));var u}const te=new Set(["browseLibrary","search","addToQueue","replaceAndPlay","playPlaylist","enqueue","addToFavourites","addToPlaylist"]),ee=new Set(["replaceAndPlay","playPlaylist"]),ie=[1e3,5e3],se=3e4,oe=2500,ae=new Set(["ok","unchanged","timeout","stale","refused","expired"]),re={seek:t=>Number.isInteger(t)&&t>=0&&t<=86400,volume:t=>Number.isInteger(t)&&t>=0&&t<=100,random:t=>"boolean"==typeof t,repeat:t=>"boolean"==typeof t},ne=new Set(["play","next","prev"]),le=new Set(["play","replaceAndPlay","playPlaylist"]),ce=new Set(["refused","not_delivered","limited","auth","plugin_outdated"]),de={play:"transport",pause:"transport",seek:"seek",volume:"volume",mute:"volume",unmute:"volume",random:"random",repeat:"repeat"};function ue(){const t=new Uint8Array(16);crypto.getRandomValues(t);let e="";for(const i of t)e+=String.fromCharCode(i);return btoa(e).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"")}const he=1e3;function pe(){try{return"undefined"!=typeof localStorage&&"wake"===localStorage.getItem("litgui.debug")}catch{return!1}}const me="local";function ve(t){switch(t){case"play":return"playing";case"pause":return"paused";case"stop":return"idle";case void 0:case null:case"":return"unavailable";default:return t}}function ge(t,e){return t?t.startsWith("http://")||t.startsWith("https://")?t:`${e}${t}`:""}const _e="litgui-ai-page";let be="";function ye(){if(be)return be;try{be=sessionStorage.getItem(_e)||""}catch{}/^[0-9a-f]{32}$/.test(be)||(be=Array.from(crypto.getRandomValues(new Uint8Array(16)),t=>t.toString(16).padStart(2,"0")).join(""));try{sessionStorage.setItem(_e,be)}catch{}return be}class fe{constructor(){this._host="",this._port=3e3,this._baseUrl="",this._ws=null,this._handshakeComplete=!1,this._firstPushStateReceived=!1,this._sid=null,this._pingIntervalMs=25e3,this._pingTimeoutMs=5e3,this._pingTimer=null,this._pongTimer=null,this._shuttingDown=!1,this._reconnectAttempts=0,this._reconnectTimer=null,this.onConnected=null,this.onConnectionTrouble=null,this.onUnauthorized=null,this.onTapFailed=null,this.onPlayerMessage=null,this.onTapDropped=null,this.onPlayerName=null,this.onZones=null,this._everConnected=!1,this._lastCloseCode=0,this._fastRetryUsed=!1,this._resumeListening=!1,this._lastResumeAt=-1/0,this._resumeTrailTimer=null,this._probeTimer=null,this._freshTimer=null,this._trailOnline=!1,this._freshFailures=0,this._afterCloseDelay=null,this._stale=!1,this._staleListeners=new Set,this._verifyPending=!1,this._unavailable=!1,this._tapLines={main:{waiting:[],sending:null},sound:{waiting:[],sending:null}},this._pushSeq=0,this._shownTimer=null,this._trackTapsOut=0,this._starts=0,this._trace=!1,this._traceT0=0,this._openedAt=0,this._lastTxAt=0,this._visibleAt=0,this._replacedWs=null,this._wakeRetries=0,this._wakeRetryUntil=0,this._wakeRetryPending=!1,this._authLatch=!1,this._verifyArmedAt=0,this._pingSeq=0,this._pongSeq=0,this._probeSeq=0,this._started=!1,this._startTimer=null,this._startSaidNo=!1,this._startWaiters=new Set,this._playSeq=0,this._connectResolve=null,this._connectReject=null,this._connectTimer=null,this._state=null,this._lastSong=null,this._emptyAt=0,this._emptyAsked=!1,this._musicAskedAt=-1/0,this._changeTimer=null,this._queue=[],this._queueKnown=!1,this._queueDoubted=!1,this._soundsTimer=null,this._soundsAsked=0,this._browseSources=[],this._lastState=null,this._stateListeners=new Set,this._queueListeners=new Set,this._devicesListeners=new Set,this._pendingResponses=new Map,this._browseRef=0,this._refSeen=!1,this._searchSeq=0,this._searchOut=null,this._ackWaiters=[]}async connect({host:t,port:e}={}){return this._host=t||window.location.hostname,this._port=e||3e3,this._baseUrl=this._httpBase(),this._shuttingDown=!1,this._reconnectAttempts=0,this._trace=pe(),this._traceT0=Date.now(),this._listenForResume(!0),this._open()}_wt(t){if(!this._trace)return;const e=Date.now();console.info(`[litgui wake] +${e-this._traceT0}ms ${t} @${new Date(e).toISOString().slice(11,23)}`)}_httpBase(){return`http://${this._host}:${this._port}`}_wsUrl(){return`ws://${this._host}:${this._port}/socket.io/?EIO=3&transport=websocket`}async disconnect(){if(this._shuttingDown=!0,this._listenForResume(!1),this._clearTimers(),clearTimeout(this._changeTimer),this._dropWaitingTaps(),this._stale=!1,this._verifyPending=!1,this._unavailable=!1,this._afterCloseDelay=null,this._trailOnline=!1,this._freshFailures=0,this._replacedWs=null,this._wakeRetryPending=!1,this._authLatch=!1,this._staleListeners.clear(),this._failPendingConnect(new Error("disconnected")),this._ws){try{this._ws.close()}catch{}this._ws=null}this._handshakeComplete=!1,this._stateListeners.clear(),this._queueListeners.clear(),this._devicesListeners.clear(),this._endRequests();for(const t of this._ackWaiters.splice(0))t()}getState(){const t=(e=this._unavailable?null:this._songState(),i=this._baseUrl,e&&"object"==typeof e?{state:ve(e.status),title:e.title||"",artist:e.artist||"",album:e.album||"",albumArt:ge(e.albumart,i),rawAlbumart:e.albumart||"",duration:e.duration||0,position:"number"==typeof e.seek?e.seek/1e3:0,positionUpdatedAt:e._receivedAt||"",volume:"number"==typeof e.volume?e.volume:0,muted:!!e.mute,shuffle:!!e.random,repeat:(s=e.repeat,o=e.repeatSingle,o?"one":s?"all":"off"),source:e.service||"",uri:e.uri||"",canSeek:!!e.uri,queuePosition:"number"==typeof e.position?e.position:-1,volumeEnabled:!e.disableVolumeControl,bitrate:e.bitrate||null,trackType:e.trackType||null,samplerate:e.samplerate||null,bitdepth:e.bitdepth||null,channels:e.channels??null,_raw:e}:{state:"unavailable",title:"",artist:"",album:"",albumArt:"",rawAlbumart:"",duration:0,position:0,positionUpdatedAt:"",volume:0,muted:!1,shuffle:!1,repeat:"off",source:"",uri:"",canSeek:!1,queuePosition:-1,volumeEnabled:!1,bitrate:null,trackType:null,samplerate:null,bitdepth:null,channels:null,_raw:{}});var e,i,s,o;return t.isStarting=!(!this._shownTimer||"idle"!==t.state&&"paused"!==t.state||!t.title&&!t.uri),t}_setStarting(t){clearTimeout(this._shownTimer),this._shownTimer=t?setTimeout(()=>this._setStarting(!1),7e3):null,this._firstPushStateReceived&&this._fireChange()}_songState(){const{state:t,isChange:e}=function(t,e,i,s,o){const a=qt(t);if(!e||!Et(t))return{state:t,isChange:!1};const r=(e,i)=>({...t,status:"stop",seek:0,position:i,title:e.title||e.name,artist:e.artist,album:e.album,albumart:e.albumart,uri:e.uri,duration:e.duration,service:e.service,trackType:e.trackType,samplerate:e.samplerate,bitdepth:e.bitdepth,channels:e.channels,bitrate:e.bitrate}),n=e[t.position];if("stop"!==t.status||!a&&n&&n.uri===t.uri)return{state:t,isChange:!1};if(i&&s<3e3&&(o||a&&!n&&e.length)){const s=e[i.position]?.uri===i.uri?i.position:e.findIndex(t=>t?.uri===i.uri);return{state:r(i,s<0?t.position:s),isChange:!0}}return e.length?{state:n?r(n,t.position):r(e[0]||{},0),isChange:!1}:{state:a?t:{...t,...It},isChange:!1}}(this._state,this._queueKnown?this._queue:null,this._lastSong,Date.now()-this._emptyAt,Date.now()-this._musicAskedAt<1e4);return e&&!this._changeTimer&&(this._changeTimer=setTimeout(()=>{this._changeTimer=null,this._fireChange()},Math.max(0,this._emptyAt+3e3-Date.now()))),t}_keepState(t){if(qt(t))qt(this._state)||(this._emptyAt=Date.now());else{this._emptyAsked=!1;const e=Et(t)&&this._queue[t.position]?.uri===t.uri;(e||"play"===t.status)&&(this._lastSong=Et(t)?t:null),e&&"play"===t.status&&(this._musicAskedAt=-1/0)}this._state=t,this._askEmpty(),this._askSounds()}_askSounds(){const t=this._state;this._queueKnown&&!this._queue.length&&"play"===t?.status&&Et(t)?!this._soundsTimer&&this._soundsAsked<ie.length&&(this._soundsTimer=setTimeout(()=>{this._soundsTimer=null,this._send("getQueue"),this._askSounds()},ie[this._soundsAsked++])):(clearTimeout(this._soundsTimer),this._soundsTimer=null,this._soundsAsked=0)}_askEmpty(){!this._emptyAsked&&this._queue.length&&qt(this._state)&&(this._emptyAsked=!0,this._send("getState"))}_fireChange(){const t=this.getState();(function(t,e){if(!t||!e)return!0;const i=Object.keys(e).filter(t=>"_raw"!==t);return i.some(i=>t[i]!==e[i])})(this._lastState,t)&&(this._lastState=t,this._fireState(t))}getVolumioUrl(){return this._baseUrl}getSensorValue(t){return this.getState()[t]||null}get queueKnown(){return this._queueKnown}get ready(){return this._handshakeComplete&&this._firstPushStateReceived}get stale(){return this._stale}get entityId(){return null}getDevices(){return[{config_entry_id:me,name:"Volumio",host:this._host,port:this._port,volumio_url:this._baseUrl,entity_id:null}]}getActiveDeviceId(){return me}getActiveDevice(){return this.getDevices()[0]}async setDevice(){}async refreshDevices(){}onDevicesChange(t){this._devicesListeners.add(t)}offDevicesChange(t){this._devicesListeners.delete(t)}async call(t,e={}){switch(t){case"get_browse_sources":return{response:{sources:await this._emitAndWait("getBrowseSources",null,"getBrowseSources")||[]}};case"browse":{const t=await this._browse(e.uri);return t?{response:t}:{response:{},missed:!0}}case"search":{const t=await this._search(e.query);return t?{response:t}:{response:{},missed:!0}}case"queue_get":return{response:{queue:await this._emitAndWait("getQueue",null,"getQueue")||this._queue}};case"queue_add":return this._fireAndAck("addToQueue",e);case"queue_remove":return this._fireAndAck("removeFromQueue",{value:e.index});case"queue_move":return this._fireAndAck("moveQueue",{from:e.from_index,to:e.to_index});case"queue_clear":return this._fireAndAck("clearQueue");case"queue_play_index":return this._fireAndAck("play",{value:e.index});case"replace_and_play":return this._fireAndAck("replaceAndPlay",e);case"save_queue_to_playlist":return this._fireAndAck("saveQueueToPlaylist",{name:e.name});case"playlist_list":return{response:{playlists:await this._emitAndWait("listPlaylist",null,"listPlaylist")||[]}};case"playlist_create":return this._fireAndAck("createPlaylist",{name:e.name});case"playlist_delete":return this._fireAndAck("deletePlaylist",{name:e.name});case"playlist_add_track":return this._fireAndAck("addToPlaylist",this._playlistTrackPayload(e));case"playlist_remove_track":return this._fireAndAck("removeFromPlaylist",this._playlistTrackPayload(e));case"playlist_play":return this._fireAndAck("playPlaylist",{name:e.name});case"playlist_enqueue":return this._fireAndAck("enqueue",{name:e.name});case"favorites_list":{const t=await this._browse("favourites");if(!t)return{response:{items:[]},missed:!0};const e=t?.navigation?.lists||[],i=[];for(const t of e)Array.isArray(t?.items)&&i.push(...t.items);return{response:{items:i}}}case"favorites_add":return this._fireAndAck("addToFavourites",e);case"favorites_remove":return this._fireAndAck("removeFromFavourites",e);case"plugin_endpoint":return{response:await this._fetchPluginEndpoint(e.endpoint,e.data)||{success:!1,error:"fetch_failed"}};default:return console.warn("[volumio-adapter] Unknown service:",t),{response:{success:!1,error:`unknown_service:${t}`}}}}_browse(t){const e=String(this._browseRef+=1);return this._emitAndWait("browseLibrary",{uri:t||"",ref:e},"browseLibrary:browse",6e4,e)}async _search(t){const e=this._searchSeq+=1;if(this._searchOut){for(;this._searchOut;)await this._searchOut;this._handshakeComplete||this._shuttingDown||await new Promise(t=>{this._ackWaiters.push(t),setTimeout(t,1e4)})}if(e!==this._searchSeq)return null;this._searchOut=this._emitAndWait("search",{value:t},"browseLibrary:search",6e4);const i=await this._searchOut;return this._searchOut=null,i}async callMethod(t,e,i,s){const o={type:t,endpoint:e,method:i};null!=s&&(o.data=s);return await this._emit("callMethod",o)?{response:{success:!0,command:"callMethod"}}:{response:{success:!1,command:"callMethod",error:"not_connected"}}}async offersNova(){const t=await this._emitAndWait("getUiConfig",{page:"system_controller/system"},"pushUiConfig");if(!t)return null;const e=(t,e)=>Array.isArray(t)?t.find(t=>t?.id===e):void 0,i=e(e(t.sections,"volumio3_ui_section")?.content,"volumio3_ui");return Array.isArray(i?.options)&&i.options.some(t=>"nova"===t?.value)}_playlistTrackPayload(t){const e={name:t.name,uri:t.uri};return null!=t.service&&(e.service=t.service),e}async _fireAndAck(t,e){return await this._emit(t,e)?{response:{success:!0,command:t}}:{response:{success:!1,command:t,error:"not_connected"}}}async play(){await this._tap("play")}async pause(){this._setStarting(!1),await this._tap("pause")}async playPause(){const t=this.getState();"playing"===t.state||t.isStarting?await this.pause():await this.play()}async stop(){await this._emit("stop")}async next(){await this._tap("next")}async prev(){await this._tap("prev")}async seek(t){const e=this.getState().duration,i=Number.isFinite(e)&&e>0?Math.min(Math.floor(e),86400):86400;return this._tap("seek",Math.max(0,Math.min(i,Math.floor(t))))}async setVolume(t){this.getState().volumeEnabled&&await this._tap("volume",Math.max(0,Math.min(100,Math.round(t))))}async mute(t){this.getState().volumeEnabled&&await this._tap(t?"mute":"unmute")}async toggleMute(){await this.mute(!this.getState().muted)}async setShuffle(t){await this._tap("random",!!t)}async setRepeat(t){if("one"===t)return console.warn("[volumio-adapter] setRepeat('one') not supported (no WS command for repeatSingle)"),void await this._tap("repeat",!1);await this._tap("repeat","all"===t)}_tap(t,e){return new Promise(i=>{const s=re[t];if(s?!s(e):void 0!==e)return this._wt(`tap ${t} dropped (invalid value)`),this._tapDropped(t),void i("dropped");let o;if("seek"===t){if(this._trackTapsOut>0)return this._wt("seek dropped (a track change is still out)"),this._tapDropped(t),void i("dropped");const e=this._state;if(!e||"string"!=typeof e.uri||""===e.uri)return this._tapDropped(t),void i("dropped");o={uri:e.uri,position:Number.isInteger(e.position)&&e.position>=0?e.position:null}}ne.has(t)&&(this._starts+=1);const a=de[t],r=this._tapLines["volume"===a?"sound":"main"];if("pause"===t&&this._overtake(r),a){const t=r.waiting.findIndex(t=>de[t.body.cmd]===a);if(-1!==t){const e=r.waiting.splice(t,1)[0];this._tapSettled(e,"replaced"),this._tapDropped(e.body.cmd)}}if(r.waiting.length>=8)return this._wt(`tap ${t} dropped (8 waiting)`),this._tapDropped(t),void i("dropped");const n={id:ue(),cmd:t};void 0!==e&&(n.args={value:e}),o&&(n.at=o),"next"!==t&&"prev"!==t||(this._trackTapsOut+=1);const l={body:n,queuedAt:Date.now(),resolve:i};"pause"===t?r.waiting.unshift(l):r.waiting.push(l),this._pumpTaps(r)})}_overtake(t){for(const e of t.waiting.filter(t=>ne.has(t.body.cmd)))t.waiting.splice(t.waiting.indexOf(e),1),this._tapSettled(e,"replaced"),this._tapDropped(e.body.cmd);t.sending&&ne.has(t.sending.tap.body.cmd)&&(t.sending.tap.pausedAt=this._starts),t.sending=null}_tapDropped(t){if(this.onTapDropped)try{this.onTapDropped({cmd:t})}catch(t){console.error("[volumio-adapter] onTapDropped hook error:",t)}}_tapSettled(t,e){"next"!==t.body.cmd&&"prev"!==t.body.cmd||(this._trackTapsOut=Math.max(0,this._trackTapsOut-1)),t.resolve(e)}async _pumpTaps(t){if(t.sending)return;const e=t.sending={tap:null};try{for(;t.sending===e&&t.waiting.length;){const i=e.tap=t.waiting.shift(),s=i.body.cmd;if(Date.now()-i.queuedAt>5e3){this._wt(`tap ${s} dropped (waited more than 5000ms)`),this._tapSettled(i,"expired"),this._tapDropped(s),this._requestState();continue}const o=this._pushSeq,{outcome:a,state:r,reason:n}=await this._sendTap(i);if(this._wt(`tap ${s}: ${a}${n?` (${n})`:""}`),r&&this._pushSeq===o?this._onDeviceState(r):!r&&this._pushSeq===o&&ae.has(a)&&this._requestState(),this._tapSettled(i,a),i.pausedAt!==this._starts||ce.has(a)||this.pause(),"ok"!==a&&"unchanged"!==a&&"timeout"!==a&&"stale"!==a)if("expired"!==a)if("auth"!==a&&"limited"!==a&&"unknown"!==a&&"plugin_outdated"!==a||this._dropWaitingTaps(),"auth"!==a){if(this.onTapFailed)try{this.onTapFailed({cmd:s,outcome:a,reason:n})}catch(t){console.error("[volumio-adapter] onTapFailed hook error:",t)}r||this._requestState()}else this.onUnauthorized&&this.onUnauthorized();else this._tapDropped(s)}}finally{t.sending===e&&(t.sending=null)}}_dropWaitingTaps(){for(const t of Object.values(this._tapLines).flatMap(t=>t.waiting.splice(0)))this._wt(`tap ${t.body.cmd}: dropped`),this._tapSettled(t,"dropped"),this._tapDropped(t.body.cmd)}async _sendTap(t){const{body:e}=t,i=Date.now();let s="unknown";for(let o=0;o<3;o++){const a=8e3-(Date.now()-i);if(a<=0)break;if(o>0&&void 0!==t.pausedAt)return{outcome:"expired",state:null};o>0&&this._wt(`tap ${e.cmd}: retry ${o} (same id)`);const r=await this._tapTry(e,Math.min(2500,a));if("retry"!==r.outcome&&"retry_not_delivered"!==r.outcome&&"retry_busy"!==r.outcome)return r;s="retry_not_delivered"===r.outcome&&"unknown_sent"!==s?"not_delivered":"unknown_sent",o+1<3&&8e3-(Date.now()-i)>250&&await new Promise(t=>setTimeout(t,250))}return{outcome:"not_delivered"===s?"not_delivered":"unknown",state:null}}async _tapTry(t,e){const i=new AbortController,s=setTimeout(()=>i.abort(),e);try{const e=await this._tapRequest(t,i.signal);if(!e)return{outcome:"retry_not_delivered"};const[s,o]=e,a=await fetch(s,{...o,cache:"no-store",signal:i.signal});let r=null;try{r=await a.json()}catch{}if(200===a.status&&r&&r.id===t.id&&ae.has(r.outcome)){if("refused"===r.outcome&&"busy"===r.reason)return{outcome:"retry_busy"};const t=r.state,e="string"==typeof r.reason?r.reason:void 0;return{outcome:r.outcome,state:t&&"object"==typeof t&&!Array.isArray(t)?t:null,reason:e}}return{outcome:this._tapStatusOutcome(a.status,r)}}catch{return{outcome:"retry"}}finally{clearTimeout(s)}}async _tapRequest(t,e){const i=await this._cloudApiBase(e);return i?[`${i}/api/tap`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(t),credentials:"omit",redirect:"error"}]:null}_tapStatusOutcome(t){return 404===t?"plugin_outdated":400===t||403===t||413===t||415===t?"not_delivered":"retry"}_onDeviceState(t){t._receivedAt=(new Date).toISOString(),this._keepState(t),this._unavailable=!1,this._fireChange()}_requestState(){!this._stale&&this._handshakeComplete&&this._ws&&this._ws.readyState===WebSocket.OPEN&&this._send("getState")}onStaleChange(t){this._staleListeners.add(t)}offStaleChange(t){this._staleListeners.delete(t)}_setStale(t){if(this._stale!==t){this._stale=t,this._wt(t?"stale":"fresh state shown");for(const e of this._staleListeners)try{e(t)}catch(t){console.error("[volumio-adapter] Stale listener error:",t)}}}_setUnavailable(t){if(this._unavailable===t)return;this._unavailable=t,this._wt(t?"connection trouble: unavailable":"state available again");const e=this.getState();this._lastState=e,this._fireState(e)}onStateChange(t){this._stateListeners.add(t)}offStateChange(t){this._stateListeners.delete(t)}onQueueChange(t){this._queueListeners.add(t)}offQueueChange(t){this._queueListeners.delete(t)}async _fetchPluginEndpoint(t,e){try{const i=await fetch(`${this._baseUrl}/api/v1/pluginEndpoint`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({endpoint:t,data:e})});if(!i.ok)return 401===i.status&&this.onUnauthorized&&this.onUnauthorized(),null;const s=await i.json();return s&&!1!==s.success?s.data:null}catch{return null}}async fetchArtistBio(t){if(!t)return null;const e=await this._fetchPluginEndpoint("metavolumio",{mode:"storyArtist",artist:t});return e&&!1!==e.success&&e.value&&"string"==typeof e.value?e.value:null}async fetchSimilarArtists(t){if(!t)return[];const e=await this._fetchPluginEndpoint("getSimilarArtists",{artist:t});return Array.isArray(e)?e:[]}async fetchAlbumStory(t,e){if(!t||!e)return null;const i=await this._fetchPluginEndpoint("metavolumio",{mode:"storyAlbum",artist:t,album:e});return i&&!1!==i.success&&i.value&&"string"==typeof i.value?i.value:null}async fetchAlbumCredits(t,e){if(!t||!e)return[];const i=await this._fetchPluginEndpoint("metavolumio",{mode:"creditsAlbum",artist:t,album:e});return i&&!1!==i.success&&Array.isArray(i.value)?i.value:[]}async _cloudApiBase(t){if(this._cloudApiBaseUrl)return this._cloudApiBaseUrl;try{const e=await fetch("cloud-config.json",t?{signal:t}:void 0);if(!e.ok)return null;if(!(e.headers.get("content-type")||"").includes("application/json"))return null;const i=await e.json(),s=i&&i.port;if(!Number.isInteger(s)||s<1||s>65535)return null;const{protocol:o,hostname:a}=window.location;return this._cloudApiBaseUrl=`${o}//${a}:${s}`,this._cloudApiBaseUrl}catch{return null}}async fetchCloudStatus(){const t={state:"unavailable",detail:"cloud service not running",deviceId:"",noAnswer:!0},e=await this._cloudApiBase();if(!e)return t;try{const i=await fetch(`${e}/api/cloud`);if(!i.ok)return t;return(i.headers.get("content-type")||"").includes("application/json")?await i.json():t}catch{return t}}async askCloudRecheck(){const t=await this._cloudApiBase();t&&await fetch(`${t}/api/recheck`,{method:"POST",headers:{"Content-Type":"application/json"},body:"{}"}).catch(()=>{})}async submitPairCode(t,e){const i=await this._cloudApiBase();if(!i)return{ok:!1,status:0,body:null};try{const{pairKey:s}=await this.fetchCloudStatus();if(!s)return{ok:!1,status:409,body:null};const o=Jt(t,s),a=await fetch(`${i}/api/pair`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify("string"==typeof e?{sealed:o,origin:e}:{sealed:o})});let r=null;if((a.headers.get("content-type")||"").includes("application/json"))try{r=await a.json()}catch{}return{ok:a.ok,status:a.status,body:r}}catch{return{ok:!1,status:0,body:null}}}async zonesRequest(t,e,i=t=>this._zonesUrl(t)){const s=new AbortController,o=setTimeout(()=>s.abort(),e);try{const e=await i(s.signal);if(!e)return null;const o=await fetch(e,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(t),credentials:"same-origin",redirect:"error",signal:s.signal}),a=(o.headers.get("content-type")||"").includes("application/json");return{status:o.status,body:a?await o.json():null}}catch{return null}finally{clearTimeout(o)}}homeRequest(t,e){return this._pluginRequest("home",t,e)}async aiRequest(t){const e=async()=>{const e=this.pinToken?.(),i=await this._pluginRequest("ai",{...t,page:ye(),...e&&{pin:e}},15e3);if(!i)throw new Error("no answer");return i};let i=await e();return 403===i.status&&"pin"===i.body?.error&&!t.brief&&await(this.onPin?.())&&(i=await e()),"status"===t.op&&200===i.status&&this.onAiStatus?.(i.body),i}pinRequest(t,e){return this._pluginRequest("pin",t,e)}async _pluginRequest(t,e,i){const s=new AbortController,o=setTimeout(()=>s.abort(),i);try{const i=await this._cloudApiBase(s.signal);if(!i)return null;const o=await fetch(`${i}/api/${t}`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(e),credentials:"omit",redirect:"error",signal:s.signal}),a=(o.headers.get("content-type")||"").includes("application/json");return{status:o.status,body:a?await o.json():null}}catch{return null}finally{clearTimeout(o)}}async _zonesUrl(t){const e=await this._cloudApiBase(t);return e&&`${e}/api/zones`}_open(){return new Promise((t,e)=>{const i=this._wsUrl();let s;try{s=new WebSocket(i)}catch(t){return void e(t)}this._ws=s,this._openedAt=Date.now(),this._lastTxAt=this._openedAt,this._pingSeq=0,this._pongSeq=0,this._probeSeq=0,this._wt("socket opening"),this._handshakeComplete=!1,this._connectResolve=t,this._connectReject=e,this._connectTimer=setTimeout(()=>{if(this._handshakeComplete)return;const t=`EIO3 handshake to ${this._host}:${this._port} timed out after 15000ms`;console.warn("[volumio-adapter]",t);try{s.close()}catch{}this._failPendingConnect(new Error(t))},15e3),s.addEventListener("open",()=>{this._ws===s&&this._wt(`socket open (${Date.now()-this._openedAt}ms after opening)`)}),s.addEventListener("message",t=>{this._ws===s&&"string"==typeof t.data&&this._onMessage(t.data)}),s.addEventListener("error",t=>{console.warn("[volumio-adapter] WebSocket error:",t)}),s.addEventListener("close",t=>{const e=t&&"number"==typeof t.code?t.code:0;if(this._ws!==s)return void(s===this._replacedWs&&this._onReplacedClose(e));this._wt(`socket closed, code ${e} (${Date.now()-this._openedAt}ms after opening)`),this._lastCloseCode=e;const i=this._afterCloseDelay??(this._probeTimer?0:null);this._afterCloseDelay=null,this._handleConnectionLost(null!==i&&4401!==e&&4503!==e?i:void 0)})})}_onMessage(t){if(!t)return;const e=t[0];return"0"===e?(this._wt("EIO open packet"),void this._parseOpenPacket(t)):"40"===t?(this._wt("namespace connected (40)"),void this._onHandshakeAck()):"3"===e?(this._pongSeq+=1,this._pongTimer&&(clearTimeout(this._pongTimer),this._pongTimer=null),void(this._probeTimer&&this._pongSeq>=this._probeSeq&&(clearTimeout(this._probeTimer),this._probeTimer=null,this._verifyPending=!1,this._wt("pong: socket alive, waiting for the fresh state"),this._awaitFresh()))):"2"!==e?"4"===e?"2"===t[1]?void this._dispatchEvent(t):"1"===t[1]?void this._handleConnectionLost():void 0:void("1"!==e||this._handleConnectionLost()):void this._sendRaw("3")}_parseOpenPacket(t){try{const e=JSON.parse(t.slice(1));this._sid=e.sid||null,this._pingIntervalMs=e.pingInterval||25e3,this._pingTimeoutMs=e.pingTimeout||5e3}catch(t){console.warn("[volumio-adapter] Failed to parse EIO3 Open packet:",t)}}_onHandshakeAck(){this._setStarting(!1),this._handshakeComplete=!0;for(const t of this._ackWaiters.splice(0))t();if(this._verifyPending=!1,this._reconnectAttempts=0,this._wakeRetries=0,this._authLatch=!1,this._replacedWs=null,this._everConnected=!0,this._fastRetryUsed=!1,this.onConnected)try{this.onConnected()}catch(t){console.error("[volumio-adapter] onConnected hook error:",t)}if(this._connectTimer&&(clearTimeout(this._connectTimer),this._connectTimer=null),this._connectResolve){const t=this._connectResolve;this._connectResolve=null,this._connectReject=null,t()}this._startPingLoop(),this._wt("getState sent"),this._emit("getState"),this._emit("getBrowseSources"),this._queueKnown=!1,this._queueDoubted=!1,this._emit("getQueue"),this.onPlayerName&&this._emit("getDeviceInfo"),this._endStart(!1),this._startSaidNo=!1,this._askStarted(),this._afterCloseDelay=null,this._stale&&this._awaitFresh()}_dispatchEvent(t){let e;try{e=JSON.parse(t.slice(2))}catch{return void console.warn("[volumio-adapter] Failed to parse SIO event JSON")}if(!Array.isArray(e)||e.length<1)return;const i=e[0],s=e.length>1?e[1]:null;switch(i){case"pushState":this._onPushState(s);break;case"pushQueue":this._onPushQueue(s);break;case"pushBrowseSources":this._onPushBrowseSources(s);break;case"pushListPlaylist":this._resolvePending("listPlaylist",Array.isArray(s)?s:[]);break;case"pushBrowseLibrary":this._onPushBrowseLibrary(s);break;case"pushMyCollectionStats":this._onStartAnswer(s);break;case"pushMethod":this._resolvePending("callMethod",s);break;case"pushUiConfig":s?.sections?.some?.(t=>"section_linking"===t?.id)||this._resolvePending("pushUiConfig",s);break;case"closeAllModals":break;case"pushDeviceInfo":case"pushDeviceName":this.onPlayerName?.(s?.name);break;case"pushMultiRoomDevices":this.onZones?.(i,s?.list);break;case"pushToastMessage":"LitGUI"===s?.title&&"error"===s.type&&"string"==typeof s.message&&this.onPlayerMessage?.(s.message);break;case"pushLitguiStart":this._setStarting(!0===s?.on);break;case"pushLitguiZones":this.onZones?.(i);break;case"pushAudioOutputs":this.onZones?.(i,s?.availableOutputs)}}_onPushState(t){if(!t||"object"!=typeof t)return;t._receivedAt=(new Date).toISOString(),this._keepState(t),this._firstPushStateReceived=!0,this._unavailable=!1;const e=!!this._probeTimer||this._verifyPending||!!this._ws&&this._ws.readyState>=2;e||(this._pushSeq+=1),this._stale&&this._wt(`pushState "${t.title||""}"${this._pageHidden()?" (page hidden)":""}${e?" (before the probe's pong: not fresh)":""}`),e||(this._clearProbe(),this._freshFailures=0),this._fireChange(),e||!this._stale||this._pageHidden()||this._setStale(!1)}_onPushQueue(t){if(!Array.isArray(t))return;const e=t;if(!e.length&&!this._queueKnown&&!this._started&&Date.now()-this._openedAt<se)return this._queueDoubted=!0,void this._resolvePending("getQueue",this._queue);this._queueKnown=!0,!e.length&&this._queue.length&&(this._emptyAt=Date.now()),this._queue=e,this._askEmpty(),this._askSounds(),this._state&&this._fireChange(),this._resolvePending("getQueue",e),this._notifyQueue(e)}_onPushBrowseSources(t){this._browseSources=Array.isArray(t)?t:[],this._resolvePending("getBrowseSources",this._browseSources)}_onPushBrowseLibrary(t){if(t?.navigation?.isSearchResult)return void this._resolvePending("browseLibrary:search",t);const{ref:e,...i}=t||{};void 0===e&&this._refSeen||(void 0!==e&&(this._refSeen=!0),this._resolvePending("browseLibrary:browse",i,e))}_askStarted(){this._startTimer=setTimeout(()=>this._startSaidNo?this._askStarted():this._endStart(!0),21e3),this._send("getMyCollectionStats")}_onStartAnswer(t){this._started||(""===t?(this._startSaidNo=!0,this._queueDoubted&&Date.now()-this._openedAt>=se&&(this._queueDoubted=!1,this._send("getQueue")),clearTimeout(this._startTimer),this._startTimer=setTimeout(()=>this._askStarted(),1e3)):this._endStart(!0))}_endStart(t){clearTimeout(this._startTimer),this._startTimer=null,this._started=t,t&&(this._queueDoubted||this._startSaidNo)&&this._send("getQueue");const e=[...this._startWaiters];this._startWaiters.clear();for(const i of e)i(t)}_endRequests(){this._endStart(!1);for(const t of[...this._pendingResponses.keys()])for(;this._pendingResponses.has(t);)this._resolvePending(t,null)}_awaitStarted(){return this._started?Promise.resolve(!0):this._handshakeComplete?new Promise(t=>{const e=s=>{clearTimeout(i),this._startWaiters.delete(e),t(s)},i=setTimeout(()=>e(!1),se);this._startWaiters.add(e)}):Promise.resolve(!1)}async _emit(t,e){if(le.has(t)&&(this._starts+=1),"stop"===t&&(this._playSeq+=1),te.has(t)&&!this._started){const e=ee.has(t)?this._playSeq+=1:0;if(!await this._awaitStarted()||e&&e!==this._playSeq)return!1}return this._send(t,e)}_send(t,e){if(ee.has(t)?this._musicAskedAt=Date.now():"clearQueue"===t&&(this._musicAskedAt=-1/0),!this._ws||this._ws.readyState!==WebSocket.OPEN||!this._handshakeComplete)return console.warn(`[volumio-adapter] Cannot emit '${t}': not connected`),!1;const i=null!=e?JSON.stringify([t,e]):JSON.stringify([t]);return this._sendRaw(`42${i}`)}_sendRaw(t){try{return this._ws.send(t),this._lastTxAt=Date.now(),!0}catch(t){return console.warn("[volumio-adapter] send failed:",t),!1}}async _emitAndWait(t,e,i,s=1e4,o){if(!this._ws||this._ws.readyState!==WebSocket.OPEN||!this._handshakeComplete)return console.warn(`[volumio-adapter] Cannot emit ${t} and wait for ${i}: not connected`),null;if(te.has(t)&&!await this._awaitStarted())return null;const a=i||t;return new Promise(i=>{let r=this._pendingResponses.get(a);r||(r=[],this._pendingResponses.set(a,r));const n={resolve:i,timer:null,ref:o};r.push(n),n.timer=setTimeout(()=>{const e=this._pendingResponses.get(a);if(e){const t=e.indexOf(n);-1!==t&&e.splice(t,1),0===e.length&&this._pendingResponses.delete(a)}console.warn(`[volumio-adapter] Timeout waiting for ${t}`),i(null),"search"===t&&this._handshakeComplete&&this._reconnectFresh()},s);if(!this._sendRaw(`42${null!=e?JSON.stringify([t,e]):JSON.stringify([t])}`)){clearTimeout(n.timer);const t=this._pendingResponses.get(a);if(t){const e=t.indexOf(n);-1!==e&&t.splice(e,1),0===t.length&&this._pendingResponses.delete(a)}i(null)}})}_resolvePending(t,e,i){const s=this._pendingResponses.get(t);if(!s||0===s.length)return;const o=void 0===i?0:s.findIndex(t=>t.ref===i);if(-1===o)return;const[a]=s.splice(o,1);a&&(a.timer&&clearTimeout(a.timer),a.resolve(e)),0===s.length&&this._pendingResponses.delete(t)}_startPingLoop(){this._stopPingLoop();const t=Math.max(this._pingIntervalMs-2e3,1e3),e=Math.min(this._pingTimeoutMs,15e3);this._pingTimer=setInterval(()=>{if(!this._ws||this._ws.readyState!==WebSocket.OPEN)return void this._stopPingLoop();this._sendPing()?(this._pongTimer&&clearTimeout(this._pongTimer),this._pongTimer=setTimeout(()=>{this._pongTimer=null,this._ws&&this._ws.readyState>=2||this._awaitsQueue()||(console.warn(`[volumio-adapter] PONG timeout (${e}ms) — connection lost`),this._handleConnectionLost())},e)):this._stopPingLoop()},t)}_awaitsQueue(){return!this._queueKnown&&!this._queueDoubted&&Date.now()-this._openedAt<12e4}_sendPing(){return!!this._sendRaw("2")&&(this._pingSeq+=1,!0)}_stopPingLoop(){this._pingTimer&&(clearInterval(this._pingTimer),this._pingTimer=null),this._pongTimer&&(clearTimeout(this._pongTimer),this._pongTimer=null)}_handleConnectionLost(t){if(this._shuttingDown)return;const e=this._handshakeComplete;if(this._wt("connection lost"+(void 0===t?"":` (reconnect in ${t}ms wanted)`)),this._handshakeComplete=!1,this._endRequests(),this._stopPingLoop(),this._clearProbe(),e&&this._setStale(!0),this._failPendingConnect(new Error("connection lost")),this._ws){try{this._ws.close()}catch{}this._ws=null}const i=this._lastCloseCode;this._lastCloseCode=0,4401!==i&&4503!==i||(this._authLatch=!0,this._wakeRetries=0);const s=!e&&void 0===t&&3===this._wakeRetries&&Date.now()<=this._wakeRetryUntil;return s&&this._wt("first connect after the wake failed -> connection trouble (session check)"),this._reportTrouble(i,s),4401!==i||this._fastRetryUsed?0!==t?void 0===t&&!e&&this._wakeRetries>0&&Date.now()+he<=this._wakeRetryUntil?(this._wakeRetries-=1,this._wt(`connect failed after the wake: retry in 1000ms (${this._wakeRetries} fast retries left)`),void this._scheduleWakeRetry()):void this._scheduleReconnect(t):void this.reconnectNow():(this._fastRetryUsed=!0,void this._scheduleReconnect(0))}_onReplacedClose(t){this._replacedWs=null,this._wt(`the replaced socket closed, code ${t}`),4401!==t&&4503!==t||this._shuttingDown||this._handshakeComplete||(this._wt(`the replaced socket closed with ${t} -> session path`),this._authLatch=!0,this._wakeRetries=0,this._fastRetryUsed=!0,this._reconnectAttempts=Math.max(this._reconnectAttempts,1),this._wakeRetryPending&&(clearTimeout(this._reconnectTimer),this._reconnectTimer=null,this._wakeRetryPending=!1,this._scheduleReconnect()),this._reportTrouble(t))}_reportTrouble(t,e=!1){const i=!this._everConnected||this._reconnectAttempts>=2||4401===t||4503===t;if((i||e)&&(i&&this._setUnavailable(!0),this.onConnectionTrouble))try{this.onConnectionTrouble({attempt:this._reconnectAttempts,closeCode:t})}catch(t){console.error("[volumio-adapter] onConnectionTrouble hook error:",t)}}_listenForResume(t){if("undefined"==typeof window||"undefined"==typeof document)return;if(t===this._resumeListening)return;this._resumeListening=t;const e=t?"addEventListener":"removeEventListener";document[e]("visibilitychange",this._onVisibilityChange),window[e]("pageshow",this._onResumeEvent),window[e]("online",this._onResumeEvent),window[e]("focus",this._onResumeEvent)}_pageHidden(){return"undefined"!=typeof document&&"hidden"===document.visibilityState}_onVisibilityChange=()=>{if(this._pageHidden())return this._wt("page hidden"),this._setStale(!0),this._verifyPending=!0,void this._clearProbe();this._trace=pe(),this._traceT0=Date.now(),this._wt("page visible"),this._onResumeEvent({type:"visibilitychange"})};_onResumeEvent=t=>{if(this._shuttingDown||this._pageHidden())return;"pageshow"===t?.type&&this._trace&&(this._traceT0=Date.now(),this._wt("pageshow"+(t.persisted?" (bfcache)":""))),("visibilitychange"===t?.type||"pageshow"===t?.type&&t.persisted)&&(this._visibleAt=Date.now(),this._wakeRetries=this._authLatch?0:3,this._wakeRetryUntil=this._visibleAt+1e4,this._replaceStaleAttempt());const e=Date.now()-this._lastResumeAt;if(e<500)return this._wt(`${t?.type||"resume"} folded into the 500ms debounce`),"online"===t?.type&&(this._trailOnline=!0),void(this._resumeTrailTimer||(this._resumeTrailTimer=setTimeout(()=>{this._resumeTrailTimer=null;const t=this._trailOnline;this._trailOnline=!1,this._shuttingDown||this._pageHidden()||(this._handshakeComplete?this._stale||this._verifyPending:t)&&(this._lastResumeAt=Date.now(),this._wt("trailing resume check"),this._resume(t?"online":"trail"))},500-e)));this._lastResumeAt=Date.now(),this._wt(`resume (${t?.type||"resume"})`),this._resume(t?.type||"resume")};_resume(t){if(!this._handshakeComplete||!this._ws)return this._authLatch&&this._reconnectTimer&&"online"!==t?void this._wt(`not connected; the auth backoff is pending -> kept (${t})`):(this._wt(`not connected (socket ${this._ws?`readyState ${this._ws.readyState}, ${Date.now()-this._openedAt}ms old`:"none"}) -> reconnect now`),void this.reconnectNow());if("focus"===t&&!this._verifyPending&&this._awaitsQueue())return;if(this._setStale(!0),this._ws.readyState>=2)return this._wt("socket closing -> wait for its close event"),void(null===this._afterCloseDelay&&(this._afterCloseDelay=0));if(this._probeTimer||this._freshTimer){if(this._verifyArmedAt>=this._visibleAt)return;this._wt("verification armed before the wake -> checked again"),this._clearProbe()}const e=Date.now()-this._lastTxAt,i=2*(this._pingIntervalMs+this._pingTimeoutMs);if(e>i)return this._wt(`nothing sent for ${e}ms (heartbeat bound ${i}ms) -> socket gone`),void this._reconnectFresh();this._wt("probe: ping + getState on the open socket"),this._sendPing()&&this._send("getState")?(this._probeSeq=this._pingSeq,this._verifyArmedAt=Date.now(),this._probeTimer=setTimeout(()=>{this._probeTimer=null,this._wt("probe deadline: no pong / pushState within 2500ms"),console.warn("[volumio-adapter] no answer 2500ms after resume — reconnecting"),this._reconnectFresh()},oe)):this._reconnectFresh()}_replaceStaleAttempt(){const t=this._ws;if(!t||this._handshakeComplete||t.readyState>=2)return;if(this._visibleAt-this._openedAt<=oe)return;this._wt(`replacing the connect attempt opened ${this._visibleAt-this._openedAt}ms before the wake`);const e=this._connectResolve?{resolve:this._connectResolve,reject:this._connectReject}:null;this._connectResolve=null,this._connectReject=null,this._connectTimer&&(clearTimeout(this._connectTimer),this._connectTimer=null),this._ws=null;try{t.close()}catch{}const i=this._reconnectAttempts;if(this.reconnectNow(),this._authLatch&&(this._reconnectAttempts=i),e){const{_connectResolve:t,_connectReject:i}=this;this._connectResolve=i=>{t?.(i),e.resolve(i)},this._connectReject=t=>{i?.(t),e.reject(t)}}}_awaitFresh(t=0){this._stale&&!this._freshTimer&&(this._verifyArmedAt=Date.now(),this._freshTimer=setTimeout(()=>{if(this._freshTimer=null,!this._stale)return;if(0===t)return this._send("getState"),void this._awaitFresh(1);const e=this._freshFailures++,i=0===e?0:Math.min(5e3*Math.pow(2,e-1),6e4);console.warn(`[volumio-adapter] no fresh state — reconnecting in ${i}ms`),this._reconnectFresh(i)},2500))}_clearProbe(){this._probeTimer&&(clearTimeout(this._probeTimer),this._probeTimer=null),this._freshTimer&&(clearTimeout(this._freshTimer),this._freshTimer=null)}_reconnectFresh(t=0){if(this._shuttingDown)return;this._clearProbe(),this._wt(`replacing the socket, reconnect in ${t}ms`);const e=this._ws;if(e&&e.readyState>=2)this._afterCloseDelay=t;else{if(this._ws=null,this._replacedWs=e,this._handshakeComplete=!1,this._endRequests(),this._stopPingLoop(),this._setStale(!0),this._verifyPending=!0,e)try{e.close()}catch{}if(t>0)return clearTimeout(this._reconnectTimer),this._reconnectTimer=null,void this._scheduleReconnect(t);this.reconnectNow()}}reconnectNow(){this._shuttingDown||this._handshakeComplete||this._ws||(this._reconnectTimer&&(clearTimeout(this._reconnectTimer),this._reconnectTimer=null),this._wakeRetryPending=!1,this._reconnectAttempts=0,this._open().catch(()=>{}))}_scheduleWakeRetry(){this._shuttingDown||this._reconnectTimer||(this._wakeRetryPending=!0,this._wt("reconnect scheduled in 1000ms (wake retry)"),this._reconnectTimer=setTimeout(()=>{if(this._reconnectTimer=null,this._wakeRetryPending=!1,!this._shuttingDown)return Date.now()>this._wakeRetryUntil?(this._wt("wake retry past the wake window -> normal backoff"),void this._scheduleReconnect()):void this._open().catch(()=>{})},he))}_scheduleReconnect(t){if(this._shuttingDown)return;if(this._reconnectTimer)return;const e="number"==typeof t?t:Math.min(5e3*Math.pow(2,this._reconnectAttempts),6e4);this._reconnectAttempts+=1,console.info(`[volumio-adapter] Reconnecting in ${e}ms (attempt ${this._reconnectAttempts})`),this._wt(`reconnect scheduled in ${e}ms (attempt ${this._reconnectAttempts})`),this._reconnectTimer=setTimeout(()=>{this._reconnectTimer=null,this._shuttingDown||this._open().catch(()=>{})},e)}_clearTimers(){this._endStart(!1),clearTimeout(this._soundsTimer),this._soundsTimer=null,this._stopPingLoop(),this._clearProbe(),this._resumeTrailTimer&&(clearTimeout(this._resumeTrailTimer),this._resumeTrailTimer=null),this._connectTimer&&(clearTimeout(this._connectTimer),this._connectTimer=null),this._reconnectTimer&&(clearTimeout(this._reconnectTimer),this._reconnectTimer=null)}_failPendingConnect(t){if(this._connectReject){const e=this._connectReject;this._connectResolve=null,this._connectReject=null,e(t)}this._connectTimer&&(clearTimeout(this._connectTimer),this._connectTimer=null)}_fireState(t){for(const e of this._stateListeners)try{e(t)}catch(t){console.error("[volumio-adapter] State listener error:",t)}}_notifyQueue(t){for(const e of this._queueListeners)try{e(t)}catch(t){console.error("[volumio-adapter] Queue listener error:",t)}}}class we extends fe{_httpBase(){return window.location.origin}_wsUrl(){return`wss://${window.location.host}/socket.io/?EIO=3&transport=websocket`}async _tapRequest(t){return[`${window.location.origin}/__litgui/cmd`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(t),credentials:"same-origin",redirect:"error"}]}_tapStatusOutcome(t,e){switch(t){case 401:return"auth";case 429:return"limited";case 400:case 403:case 404:case 413:case 415:return"not_delivered";case 502:return"plugin_outdated"===e?.error?"plugin_outdated":"device_refused"===e?.error?"refused":"retry";default:return"retry"}}async aiRequest(t){const e=await fetch(`${window.location.origin}/__litgui/ai`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(t),credentials:"same-origin",redirect:"error"});let i=null;try{i=await e.json()}catch(t){i=null}return{status:e.status,body:i}}async _zonesUrl(){return`${window.location.origin}/__litgui/zones`}homeRequest(t,e){return this.zonesRequest(t,e,()=>`${window.location.origin}/__litgui/home`)}async fetchCloudStatus(){return null}async submitPairCode(t,e){return null}}const xe=t=>String(t||"").replace(/^\//,"").replace(/^music-library\//,"mnt/"),ke=(t,e)=>!!t?.uri&&xe(t.uri)===xe(e?.uri);function $e(t,e,i){let s=-1;return t.forEach((t,o)=>{ke(t,e)&&(s<0||Math.abs(o-i)<Math.abs(s-i))&&(s=o)}),s}const Se=[10,25],Ae={paragraphs:["AI playlists send your request and details of your tracks (like title and artist) to LitGUI's AI service on Cloudflare. LitGUI keeps a usage record, never your text, usually for 35 days."],linkText:"Full details"},Ce=/^https:\/\/[a-z0-9.-]+$/;function Te(t,e=!1){return Ce.test(t||"")?`${t}/ai${e?"#app":""}`:null}const Le={planning:"Planning…",searching:"Searching your music…",choosing:"Choosing tracks…"},Pe="Couldn't confirm this change was saved. Checking…",qe="That change wasn't saved. Try again.",Ee="Couldn't confirm the playlist started. Checking…",Ie="Couldn't check whether the playlist started. Open AI playlists again to see.",Me="Couldn't confirm the playlist started. Try again.",Ve="Your queue changed. Review and choose again.",De="This playlist is no longer available. Build it again.",Re="Clear and add removes the other songs from the queue and keeps the one that is playing.",Ue="The tracks aren't in the queue yet, so it wasn't cleared. Check the queue before building again.",ze="Already in the queue",He="The player is still adding the earlier tracks. Wait up to a minute, then choose again.",Oe="Something changed on this player. Check and try again.",Be="AI history cleared.",Ne="AI is off on this player.",je="AI playlists aren't available on this player right now.",Qe="Couldn't build this playlist. Try rewording your request.",Fe={busy:"An AI playlist is already being built.",ai_busy:"An AI playlist is already being built.",not_enough_matches:"Couldn't find enough matching tracks in your library and services. Try a broader prompt.",seed_changed:"The starting track changed. Check it and try again.",plugin_outdated:"Update the LitGUI plugin to use AI playlists.",payment_grace:"Update your payment method to keep using AI",subscription_required:"AI playlists need an active LitGUI Cloud subscription",device_limit:"This player is over your plan's device limit. Remove a device on your dashboard to use AI here.",unavailable:"AI playlists are temporarily unavailable.",ai_global_cap:"AI playlists are temporarily unavailable.",ai_rate:"Too many AI requests. Try again in a minute.",rate_limited:"Too many requests from this player. Try again in a minute.",queue_failed:"The tracks aren't in the queue yet. Check the queue before building again.",seed_unavailable:"This source can't be used as a starting track.",auth:"AI stopped: this player is no longer linked to your account",ai_not_ready:je,ai_uncertain:Pe,job_not_found:De,state_changed:Ve,ai_unavailable:"AI playlists are temporarily unavailable.",plan_invalid:Qe,pick_invalid:Qe,too_large:"This request is too large for AI playlists. Try a shorter or more specific prompt.",service_off:"AI playlists can't use your sources right now. Switch on another one in Settings, or try later.",seed_service_off:"This track's music service can't be used right now. Try another track, or build without one.",source_off:"None of your AI sources is on this player. Switch one on in Settings.",seed_source_off:"This track's source is off for AI playlists. Switch it on in Settings, or use another track.",device_error:"Something went wrong on the player. Try again.",device_unreachable:"LitGUI can't reach this player over the internet right now. Try again in a minute.",consent_withdrawn:Ne,cleared:Be},Ge="Starting AI Radio…",Ze="AI Radio started",We="AI Radio is already starting.",Ke="Your AI Radio is ready.",Ye="The AI Radio songs are in the queue, but playback didn't start.",Xe="The AI Radio songs are in the queue. It wasn't cleared, so playback didn't start.",Je="Couldn't confirm that AI Radio started. Open AI playlists to check.",ti="Couldn't confirm that AI Radio started. Check the queue.",ei="AI Radio was stopped. Try again.",ii="Couldn't start AI Radio from this. Try again, or try another song or album.",si={not_enough_matches:"Not enough similar music found. Try another song or album.",seed_unavailable:"AI Radio can't start from this. Try another song or album.",bad_request:"AI Radio can't start from this. Try another song or album.",payload_too_large:"AI Radio can't start from this. Try another song or album.",seed_source_off:"This music source is switched off for AI playlists. Switch it on in Settings, or start from another one.",seed_service_off:"AI playlists can't use this music service right now. Start from another one, or try again later.",plan_invalid:ii,pick_invalid:ii,too_large:ii},oi="AI playlists aren't active for this player on your LitGUI account.",ai="This phone isn't linked to this player any more. Link it again to use AI playlists.",ri={subscription_required:oi,payment_grace:oi,device_limit:oi,not_linked:ai,token_revoked:ai,token_expired:ai,token_invalid:ai,app_upgrade_required:"Update the LitGUI app to use AI playlists.",no_internet:"This phone can't reach LitGUI. AI playlists need the internet, also at home."},ni="The owner can change that on litgui.com.",li={home_off:"AI playlists are switched off on this page. The owner can allow them on litgui.com.",consent_required:"AI playlists are switched off on this page. The owner can allow them on litgui.com.",consent_withdrawn:"AI playlists are switched off on this page. The owner can allow them on litgui.com.",home_waiting:"Someone at home has a finished playlist waiting. Add or discard it there, or try again in 10 minutes.",away_waiting:"A finished playlist is waiting on litgui.com. Add or discard it there, or try again in 10 minutes.",stopped:"AI playlists were switched off on this page, so this one was stopped.",clock:"The player is still getting ready. Try again in a minute.",count_failed:"That didn't work. Try again in a minute.",pin:"This player's PIN can't be checked, so AI playlists stay off here. Set the PIN again in Settings.",rate_limited:"That was a lot at once. Try again in a minute.",unreachable:"The player can't reach LitGUI. Check its internet connection, then try again.",auth:"This player isn't linked to a LitGUI account any more.",device_limit:"This player is over the plan's device limit. The owner can change that on litgui.com.",subscription_required:"AI playlists need an active LitGUI Cloud subscription. The owner can see to that on litgui.com.",payment_grace:"The payment method needs an update. The owner can do that on litgui.com.",source_off:`None of the AI sources is on this player. ${ni}`,service_off:`AI playlists can't use their sources right now. ${ni}`,seed_source_off:`This music source is off for AI playlists. Start from another one. ${ni}`,network:"The player isn't answering. Try again in a moment."},ci=new Set(["ai_not_ready","plugin_outdated","clock"]),di=t=>0===t.status&&"not_linked"!==t.error||429===t.status||t.status>=500&&!ci.has(t.error),ui=t=>di(t)&&429!==t.status&&"no_internet"!==t.error&&"unavailable"!==t.error;function hi(t,e="2-digit"){return new Date(function(t=Date.now()){const e=new Date(t);return Date.UTC(e.getUTCFullYear(),e.getUTCMonth(),e.getUTCDate()+1)}(t)).toLocaleTimeString([],{hour:e,minute:"2-digit"})}const pi="That's all for today on this page.";const mi=(t,e)=>Object.hasOwn(t,e)?t[e]:void 0;function vi(t,e=Date.now()){return"ai_daily_cap"===t?`Today's AI allowance for your account is used up. It resets at ${hi(e)}.`:"ai_plan_cap"===t?`Today's AI playlist limit for your account is reached. It resets at ${hi(e)}.`:Fe[t]||"Couldn't reach LitGUI. Try again in a moment."}function gi(t){return"not_cleared"===t.error?t.added?`Added ${t.added} of the new tracks. Your old songs are still in the queue.`:"The new tracks aren't in the queue any more, so it wasn't cleared.":t.added?`Added ${t.added} tracks to the queue.`:ze}const _i=new Set(["planning","searching","choosing"]);function bi(t){return Array.from(Wt((new TextEncoder).encode(t)),t=>t.toString(16).padStart(2,"0")).join("")}function yi(t){const e=String(t).replace(/[\u0000-\u001f\u007f-\u009f]+/g," ").trim();return Array.from(e).slice(0,200).join("").trim()}class fi{constructor({onRadio:t=()=>{},now:e=()=>Date.now(),request:i,setTimer:s=(t,e)=>setTimeout(t,e),clearTimer:o=t=>clearTimeout(t),onChange:a=()=>{},onPlaced:r=()=>{},onMissed:n=()=>{},track:l=null,inApp:c=!1,atHome:d=!1}){this.onRadio=t,this.now=e,this.radio=null,this.sheetMessage="",this.notice="",this.request=i,this.inApp=c,this.atHome=d,this.setTimer=s,this.clearTimer=o,this.onChange=a,this.onPlaced=r,this.onMissed=n,this.latePolls=0,this.missedPolls=0,this.pollGen=0,this.view="loading",this.status=null,this.job=null,this.message="",this.added=0,this.busy=!1,this.pending=null,this.seed=null,this.seedPending=null,this.seedSeq=0,this.shown=l?{uri:l.uri,position:l.position}:null,this.trackRev=0,this.statusTrack=null,this.statusSeq=0,this.currentSeq=0,this.timer=null,this.closed=!1}async confirmSeed(t){const e=++this.seedSeq;if(this.seed=null,this.seedPending=t&&t.title&&"string"==typeof t.uri&&t.uri?{...t}:null,!this.seedPending)return this._set({message:this._copy("seed_changed")});const i=await this._fresh();if(e!==this.seedSeq)return;const s=i.ok&&i.data.radio&&i.data.radio.current;if(s&&s.position===t.position&&void 0===s.seed)return this._set({seedPending:null,message:this._copy("seed_unavailable")});const o=!!s&&s.position===t.position&&"string"==typeof s.salt&&!!s.seed&&await async function(t,e){return bi(t+e).slice(0,12)}(s.salt,t.uri)===s.marker,a=o?await async function(t,e,i,s){return bi(JSON.stringify(["litgui-ai-seed-v2",t,e,i,s.service,s.title,s.artist,s.album])).slice(0,12)}(s.salt,s.position,t.uri,s.seed):null;return e===this.seedSeq?o?void this._set({seedPending:null,seed:{...s.seed,uri:t.uri,marker:a,position:s.position},message:""}):this._set({seedPending:null,message:this._copy("seed_changed")}):void 0}clearSeed(){this.seedSeq++,this._set({seed:null,seedPending:null})}dropSeed(){(this.seed||this.seedPending)&&(this.seedSeq++,this._set({seed:null,seedPending:null,message:this._copy("seed_changed")}))}trackChanged(t){const e=t?{uri:t.uri,position:t.position}:null,i=this.shown;if(i===e||i&&e&&i.uri===e.uri&&i.position===e.position)return;this.shown=e,this.trackRev++,this.statusTrack=null;const s=this.seed||this.seedPending;!s||t&&t.uri===s.uri&&t.position===s.position||this.dropSeed(),this.status&&this.status.radio&&this.status.radio.current&&this._set({status:{...this.status,radio:{...this.status.radio,current:void 0}}})}seedOffered(t){const e=this.status&&this.status.radio&&this.status.radio.current,i=this.statusTrack;return!!(t&&t.title&&e&&e.seed&&e.position===t.position&&i&&i.uri===t.uri&&i.position===t.position)}async _readStatus(t=null){const e=this.trackRev,i=this.closed,s=i?0:++this.statusSeq,o=await this._send({op:"status",...i&&{brief:!0}});if(null!==t&&t!==this.pollGen)return{stale:!0};if(!o.ok)return o;let a=o.data;const r=a.radio&&"object"==typeof a.radio?a.radio:{},n=r.current;if(!(!i&&e===this.trackRev&&s>this.currentSeq)){const t=this.status&&this.status.radio&&this.status.radio.current;return a={...a,radio:{...r,current:t}},this.status=a,{ok:!0,data:a,dropped:!1}}this.currentSeq=s,this.status=a,this.statusTrack=this.shown;let l=!1;return n||!this.seed&&!this.seedPending||(this.seedSeq++,this.seed=null,this.seedPending=null,l=!0),{ok:!0,data:a,dropped:l}}_set(t){Object.assign(this,t),this.onChange()}_copy(t,e=!1){return this.atHome&&function(t,e){return"home_limit"===t?`${pi} It starts again at ${hi(e,"numeric")}. You can go on at litgui.com.`:"ai_daily_cap"===t||"ai_plan_cap"===t?vi(t,e).replace("your account","the owner's account"):mi(li,t)}(t,this.now())||e&&si[t]||this.inApp&&ri[t]||vi(t)}get linkEnded(){return this.message===ai}async _call(t){let e;try{e=await this.request(t)}catch(t){return{error:"network",status:0}}const i=e&&e.body&&"object"==typeof e.body?e.body:{};return 200===e.status?"ai_not_ready"===i.reason?{error:i.reason,status:503}:{ok:!0,data:i}:{error:"string"==typeof i.error?i.error:"network",status:e.status,gens:i.gens}}async _send(t){let e=await this._call(t);return"replay_horizon"===e.error&&(e=await this._call(t)),e}async open(){this.closed=!1,this.notice="";const t=this.sheetMessage;this.sheetMessage="",await this.refresh(),t&&"ready"===this.view&&this._set({message:t})}switchedOff(){const t=this.job&&!this.radio;this.job=null,this._set({view:"loading",...t&&{notice:li.stopped}})}close(){this.closed=!0,this.radio?.consent&&(this.radio=null),this.radio||this._stopPoll()}async startRadio(t){return this.radio||this.busy?this.onRadio("busy",We):(this._stopPoll(),this.radio={start:t,seen:this.now(),auto:!0},this.onRadio("building",Ge),this._buildRadio())}_endRadio(t){this.radio=null,this.closed&&this._stopPoll(),this._set({message:this.closed?"":t,view:"progress"===this.view||"checking"===this.view?"form":this.view}),this.onRadio("ended",t)}_radioToSheet(t=""){this.radio=this.radio.consent?this.radio:null,this.closed&&(this.sheetMessage=t),this._set({message:t}),this.onRadio("sheet",t)}async _buildRadio(){const t=this.radio;this._set({busy:!0,message:""});try{const e=await this._readStatus();if(this.radio!==t)return;if(!e.ok)return this._endRadio(this._copy(e.error,!0));const i=e.data;if(this.atHome&&(!i.consent||!i.home))return this._endRadio(this._copy("home_off"));if(!i.consent)return t.consent=!0,this._set({view:"disclosure"}),this._radioToSheet();const{epoch:s,jobSeq:o,consentGen:a,historyGen:r}=i.gens,n=await this._send({op:"build",start:t.start,count:25,expect:{epoch:s,jobSeq:o,consentGen:a,historyGen:r}});if(this.radio!==t)return void(n.ok&&await this._send({op:"cancel",jobId:n.data.job.id,jobToken:n.data.job.token}));if(!n.ok)return this._endRadio(ui(n)||"ai_uncertain"===n.error?Je:"stale_gen"===n.error?Oe:this._copy(n.error,!0));const l=n.data.job;if("failed"===l.phase)return this._endRadio(this._copy(l.error,!0));t.jobId=l.id,t.seen=this.now(),this.job={id:l.id,token:l.token},this._set({view:"progress",message:Le[l.phase]||Le.planning}),this._poll()}finally{this._set({busy:!1})}}_radioStatus(t){const e=this.radio;if(!e||!e.jobId)return!1;const i=this.now();i-e.seen>2e4&&(e.auto=!1),e.seen=i;const s=t.job&&t.job.id===e.jobId?t.job:null;return(!s||!_i.has(s.phase))&&(this._stopPoll(),s&&"ready"===s.phase&&s.ready?(this.job={id:s.id,token:s.token},e.auto?this._placeRadio(s):(this._set({view:"ready"}),this._radioToSheet(Ke)),!0):(this.job=null,this._endRadio(s&&"failed"===s.phase?this._copy(s.error,!0):s&&"consent_withdrawn"===s.error?this._copy(s.error):this.atHome&&!t.home?li.home_off:ei),!0))}async _placeRadio(t){const e=this.radio;let i;e.jobId=null,e.placing=!0,this.onRadio("placing",Ge),this._set({busy:!0});try{i=await this._send({op:"place",jobId:t.id,jobToken:t.token,choice:"replace",stateToken:t.ready.stateToken})}finally{this._set({busy:!1})}if(this.radio===e){if(i.ok){const{added:t,at:s,error:o}=i.data.job;return this.job=null,o||!t?this._endRadio(o?Xe:ze):(this.radio=null,this.closed&&this._stopPoll(),this._set({view:"form",message:""}),this.onRadio("placed","",{start:e.start,placed:{added:t,at:s}}))}if("state_changed"===i.error||"busy"===i.error){const s=await this._readStatus();if(this.radio!==e)return;if(s.ok&&s.data.job?.id===t.id&&s.data.job.ready)return this._set({view:"ready"}),this._radioToSheet("busy"===i.error?He:Ve)}this.job=null,this._endRadio("queue_failed"===i.error?Ue:ui(i)?ti:this._copy(i.error,!0))}}async cancelRadio(){if(!this.radio||this.radio.placing)return;const t=this.radio.jobId?this.job:null;this.radio=null,this._stopPoll(),this.job=null,this._set({view:"progress"===this.view?"form":this.view,message:""}),this.onRadio("ended",""),t&&await this._send({op:"cancel",jobId:t.id,jobToken:t.token})}_stopPoll(){this.timer&&this.clearTimer(this.timer),this.timer=null,this.pollGen++}_poll(t=1500){if(this._stopPoll(),this.closed&&!this.radio)return;const e=this.pollGen;this.timer=this.setTimer(()=>(this.timer=null,this.refresh(e)),t)}async refresh(t=null){const e=await this._readStatus(t);if(this.closed&&!this.radio||e.stale)return;if(!e.ok)return this._stopPoll(),("progress"===this.view||"checking"===this.view)&&di(e)&&this.missedPolls<5?(this.missedPolls++,this._poll(1500*(this.missedPolls+1))):(this.missedPolls=0,this.radio?.jobId?(this._set({view:"unavailable"}),this._endRadio(Je)):void this._set({view:"unavailable",message:void 0!==this.pending?.lost&&di(e)?Ie:this._copy(e.error)}));this.missedPolls=0;const i=e.data;return i.uncertain?(this._set({view:"checking",message:Pe}),this._poll()):this.pending?.lost>0&&i.gens.epoch===this.pending.expect.epoch&&i.gens.jobSeq===this.pending.expect.jobSeq?(this.pending.lost--,this._set({view:"checking",message:Ee}),this._poll()):this.pending?this._settleUncertain(i):void this._fromStatus(i,e.dropped?this._copy("seed_changed"):void 0)}_fromStatus(t,e){if(this._radioStatus(t))return;const i=t.job,s=i&&this.job&&i.id===this.job.id,o=!s||"cancelled"!==i.phase||"cleared"!==i.error&&"consent_withdrawn"!==i.error?null:this._copy(i.error);return o&&(this.job=null),!this.atHome||t.consent&&t.home?(this.notice="",t.consent?i&&_i.has(i.phase)?(this.job={id:i.id,token:i.token},this._set({view:"progress",message:Le[i.phase]||""}),this._poll()):(this._stopPoll(),i&&"ready"===i.phase&&i.ready?(this.job={id:i.id,token:i.token},void this._set({view:"ready",message:e??""})):s&&"failed"===i.phase&&"queue_failed"===i.error&&"form"===this.view&&this.latePolls>0?(this.latePolls--,this._set({}),this._poll()):s&&"failed"===i.phase?(this.job=null,"seed_changed"===i.error&&(this.seed=null),void this._set({view:"form",message:this._copy(i.error)})):s&&"expired"===i.phase?(this.job=null,void this._set({view:"form",message:De})):s&&"placed"===i.phase?(this.job=null,void this._set({view:"form",message:gi(i)})):(this.job=null,void this._set({view:"form",message:o??e??""}))):(this._stopPoll(),void this._set({view:"disclosure",message:o??e??""}))):(this._stopPoll(),this.switchedOff(),this._set({view:"unavailable",message:this.notice||this._copy("home_off")}))}_settleUncertain(t){const{op:e,expect:i,lost:s}=this.pending;if(this.pending=null,void 0!==s){const e=t.gens.epoch===i.epoch&&t.gens.jobSeq>i.jobSeq;e&&(this.job={id:`${i.epoch}:${i.jobSeq+1}`});const s=t.job&&"ready"===t.job.phase;return this._fromStatus(t,s?"":e?De:Me)}const o=function(t,e,i){if(!i||!e||i.epoch!==e.epoch)return!1;switch(t){case"consent":case"withdraw":return i.consentGen===e.consentGen+1;case"clearHistory":return i.historyGen===e.historyGen+1;default:return!1}}(e,i,t.gens);let a;a="build"===e?Me:o?"clearHistory"===e?Be:"withdraw"===e?Ne:"":qe,this._fromStatus(t,a)}_uncertain(t,e){this.pending={op:t,expect:e},this.job=null,this._set({view:"checking",message:Pe}),this._poll()}async _refused(t,e,i){return"ai_uncertain"===t.error?(this._uncertain(e,i),!0):("consent_required"===t.error||"home_off"===t.error)&&(await this.refresh(),!0)}async _fresh(){const t=await this._readStatus();return t.dropped&&this._set({message:this._copy("seed_changed")}),t}async accept(){if(!this.busy){this._set({busy:!0,message:""});try{const t=await this._fresh();if(!t.ok)return this._set({view:"unavailable",message:this._copy(t.error)});const e=t.data.gens,i={epoch:e.epoch,consentGen:e.consentGen},s=await this._send({op:"consent",version:6,expect:i});if(s.ok)return this.radio?.consent?(Object.assign(this.radio,{seen:this.now(),consent:!1}),this.onRadio("building",Ge),this._buildRadio()):this.refresh();if(await this._refused(s,"consent",i))return;if("stale_gen"===s.error)return this.refresh();this._set({message:this._copy(s.error)})}finally{this._set({busy:!1})}}}async build({prompt:t,count:e,useSeed:i}){if(!this.busy&&!this.seedPending){this.latePolls=0,this._stopPoll(),this._set({busy:!0,message:""});try{const s=await this._fresh();if(!s.ok)return this._set({message:this._copy(s.error)});const o=s.data;if(i&&!this.seed)return this._set({message:this._copy("seed_changed")});const a=function({prompt:t,count:e,seedMarker:i},s){const o={prompt:yi(t),count:e,expect:{epoch:s.epoch,jobSeq:s.jobSeq,consentGen:s.consentGen,historyGen:s.historyGen}};return i&&(o.seed={marker:i}),o}({prompt:t,count:e,seedMarker:i?this.seed.marker:null},o.gens),r=await this._send({op:"build",...a});if(r.ok){const t=r.data.job;return this.job={id:t.id,token:t.token},"failed"===t.phase?("seed_changed"===t.error&&(this.seed=null),this._set({view:"form",message:this._copy(t.error)})):(this._set({view:"progress",message:Le[t.phase]||Le.planning}),this._poll())}if(await this._refused(r,"build",a.expect))return;if(ui(r))return this.pending={op:"build",expect:a.expect,lost:8},this.missedPolls=0,this._set({view:"checking",message:Ee}),this._poll();if("stale_gen"===r.error)return await this.refresh(),this._set({message:Oe});this._set({message:this._copy(r.error)})}finally{this._set({busy:!1})}}}get canReplace(){const t=this.status&&this.status.job&&this.status.job.ready;return!!t&&Array.isArray(t.choices)&&t.choices.includes("replace")}async place(t){if(!this.busy&&this.job&&this.status&&this.status.job&&this.status.job.ready&&"playnow"!==t&&("replace"!==t||this.canReplace)){this._set({busy:!0,message:""});try{const e=this.status.job.ready,i={op:"place",jobId:this.job.id,jobToken:this.job.token,choice:t,stateToken:e.stateToken};"playnow"===t&&(i.expect={epoch:this.status.gens.epoch,rev:e.rev});const s=await this._send(i);if(s.ok){const i=s.data.job;return this.job=null,this._stopPoll(),"discard"===t?this._set({view:"form",message:""}):i.error?this._set({view:"form",message:gi(i)}):(this._set({view:"form",message:""}),this.onPlaced(i.added,e.count,i.at))}if("queue_failed"===s.error)return this._set({view:"form",message:"replace"===t?Ue:this._copy(s.error)}),this.latePolls=20,this._poll();if("state_changed"===s.error)return await this.refresh(),this._set({message:Ve});if("busy"===s.error)return await this.refresh(),this._set({message:He});if("already_placed"===s.error)return this.refresh();if("job_not_found"===s.error)return this.job=null,await this.refresh(),this._set({view:"form",message:De});if(await this._refused(s,"place",null))return;this._set({message:this._copy(s.error)})}finally{this._set({busy:!1}),this.closed&&this.message&&this.onMissed(this.message)}}}async cancel(){if(this.radio)return this.cancelRadio();if(!this.job)return;const t=await this._send({op:"cancel",jobId:this.job.id,jobToken:this.job.token});if(this.job=null,t.ok||"job_not_found"===t.error)return this.refresh();this._set({message:this._copy(t.error)})}async _unambiguous(t,e){if(!this.busy){this._set({busy:!0,message:""});try{for(let i=0;i<2;i++){const i=await this._fresh();if(!i.ok)return this._set({message:this._copy(i.error)});const s=e(i.data.gens),o=await this._send(s);if(o.ok)return this.job=null,await this.refresh(),this._set({message:"clearHistory"===t?Be:Ne});if("stale_gen"!==o.error){if(await this._refused(o,t,s.expect))return;return this._set({message:this._copy(o.error)})}}this._set({message:Oe})}finally{this._set({busy:!1})}}}clearHistory(){return this._unambiguous("clearHistory",t=>({op:"clearHistory",expect:{epoch:t.epoch,historyGen:t.historyGen}}))}withdraw(t=!1){return this._unambiguous("withdraw",e=>{const i={epoch:e.epoch,consentGen:e.consentGen,radioGen:e.radioGen};return t&&(i.historyGen=e.historyGen),t?{op:"consent",withdraw:!0,clear:!0,expect:i}:{op:"consent",withdraw:!0,expect:i}})}}const wi={unavailable:"Cloud service not running",idle:"Not paired",starting:"Starting…",claiming:"Pairing…","waiting-tunnel":"Paired, connecting…",running:"Connected",revoked:"Access revoked. Pair again to restore it.",unsupported:"Remote access isn't supported on this device (unsupported processor).",server_mismatch:"This player is set up for another LitGUI server, so remote access is paused."},xi={"claim failed HTTP 400":"That code isn't valid or has expired. Get a new pairing code from your dashboard.","claim failed HTTP 429":"Too many attempts. Wait a minute, then try again.","pairing code expired -- enter a new one":"That code expired before it could be used. Get a new one from your dashboard.","enter the pairing code again":"Enter the pairing code again.","pairing code was for another server -- enter it again":"Enter the pairing code again.","claim prep failed (invalid code)":"That code isn't valid. Check it and try again.","401 pre-first-fetch":"Pairing didn't finish. Remove the player on your dashboard, then pair again.","no internet connection, or the download server can't be reached; the player keeps trying":"Check the player's internet connection. The player keeps trying.","cloudflared failed pin verification":"Remote access couldn't start. The player keeps trying.","tunnel process exited":"Reconnecting…"};function ki(t){return t&&t.state?t.state:"unavailable"}const $i={subscription_required:"Remote access is paused: your subscription isn't active. Renew it on your dashboard. It can take 15 minutes.",device_limit:"Remote access is paused: your account has more players than your plan allows. Remove one on your dashboard. It can take 15 minutes.",suspended:"Remote access paused by your LitGUI account. See your LitGUI dashboard."};function Si(t){if("string"!=typeof t||/[\s?#@\\]/.test(t))return null;let e;try{e=new URL(t)}catch{return null}return"https:"!==e.protocol||!e.hostname||e.username||e.password||"/"!==e.pathname||e.search||e.hash||t.toLowerCase().replace(/\/$/,"")!==e.origin?null:{href:new URL("/dashboard",e.origin).href,host:e.host}}function Ai(t){const e=ki(t),i=t&&"string"==typeof t.detail?t.detail:"";return"error"===e?function(t){return Object.prototype.hasOwnProperty.call(xi,t)?xi[t]:/^claim failed HTTP \d{3}$/.test(t)?"Couldn't reach LitGUI. Try again in a minute.":t.startsWith("pairing not confirmed -- ")?"Pairing wasn't confirmed. Enter the code again, or get a new one.":"Error: "+(t||"unknown")}(i):"unsupported"===e&&"needs Volumio 4"===i?"Remote access needs Volumio 4.":"server_mismatch"===e&&t.claimed?wi[e]+" Its link to your account is kept.":"lapsed"===e?$i[i]||$i.suspended:"revoked"===e&&i.startsWith("verifying with server")?"Verifying access with the server…":"waiting-tunnel"===e&&i.startsWith("connection lost")?"Not connected right now. Checking…":"running"===e&&t&&t.name?'Connected as "'+t.name+'"':wi[e]||e}function Ci(t){return!(!t||!t.claimed)||["running","waiting-tunnel","lapsed"].includes(ki(t))}function Ti(t){const e=ki(t);return"idle"!==e&&"error"!==e||t&&"string"==typeof t.origin?"":"Update LitGUI in Volumio under Plugins, then enter the pairing code."}function Li(t){const e=ki(t);return("idle"===e||"error"===e)&&!Ci(t)&&"string"==typeof t.origin}const Pi="This player is now set up for another LitGUI server. Get a code from that server's dashboard.";const qi=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,Ei=new Set(["https://litgui.com","https://preview.litgui.com"]),Ii="ai";function Mi(t,e,{text:i,label:s,byHand:o}){const a=Si(t.apiBase);if(!a||!Ei.has(new URL(a.href).origin))return{text:o};if(!qi.test(t.deviceId||""))return{text:o,href:a.href,label:"Open LitGUI dashboard"};const r=new URLSearchParams({device:t.deviceId,path:`/?${Ii}=${e}`});return{text:i,href:`${new URL(a.href).origin}/open?${r}`,label:s}}function Vi(t){if("string"!=typeof t)return"";const e=[...t.slice(0,1e3).replace(/[\p{Cs}\p{Bidi_Control}]/gu,"").replace(/[\p{Cc}\p{Z}]+/gu," ").trim()];return e.length?`${e.length>50?e.slice(0,49).join("").trimEnd()+"…":e.join("")} | LitGUI`:""}const Di=[["mpd","My music"],["qobuz","Qobuz"],["tidal","Tidal"]];function Ri(t){const{sources:e,serverOff:i}=t||{};if(!Array.isArray(e?.has)||!Array.isArray(e.on))return null;const s=Array.isArray(i)?i:[],o=e.on.filter(t=>e.has.includes(t)&&!s.includes(t));return Di.filter(([t])=>e.has.includes(t)).map(([t,i])=>({id:t,name:i,on:e.on.includes(t),available:!s.includes(t),last:1===o.length&&o[0]===t}))}function Ui(t){return(Ri(t)||[]).filter(t=>t.on&&t.available).map(t=>t.name).join(", ")}async function zi(t){try{const{status:e,body:i}=await t({op:"status",brief:!0});return 200===e?i?.gens?i:null:["ai_not_ready","plugin_outdated"].includes(i?.error)?null:void 0}catch{return}}const Hi={mpd:/^(?:music-library|mnt)\/./,qobuz:/^qobuz:\/\/song\//,tidal:/^tidal:\/\/song\//},Oi={mpd:/^albums:\/\/[^/]+\/[^/]+$/,qobuz:/^qobuz:\/\/album\//,tidal:/^tidal:\/\/album\//},Bi=256,Ni=160,ji=160;function Qi(t,e){let i="",s=0;for(const o of String(t||"").replace(/[\u0000-\u001f\u007f-\u009f]|\p{Cs}/gu,"").trim()){if(s+=(new TextEncoder).encode(o).length,s>e)break;i+=o}return i.trim()}function Fi(t){const{uri:e,service:i,type:s}=t||{};if("string"!=typeof e||!Object.hasOwn(Hi,i))return null;const o="album"===t.context||"album_card"===t.context||"album"===s;let a=e;if(o&&"mpd"===i&&/^(?:artists:\/\/|genres:\/\/[^/]+\/)[^/]+\/[^/]+$/.test(e)&&t.artist&&t.title&&(a=`albums://${encodeURIComponent(t.artist)}/${encodeURIComponent(t.title)}`),!(o?Oi:Hi)[i].test(a))return null;if(!o&&s&&!["song","track"].includes(s))return null;const r=Qi(t.title||t.name,Bi);return r?{kind:o?"album":"song",service:i,uri:a,title:r,artist:Qi(t.artist,Ni),album:Qi(o?t.title:t.album,ji)}:null}const Gi=t=>String(t).replace(/^music-library\//,"mnt/"),Zi=t=>String(t||"").trim().toLowerCase();function Wi(t,e){if(e.service!==t.service)return!1;if("song"===t.kind)return Gi(e.uri)===Gi(t.uri);const[i,s]=[Zi(e.album),Zi(t.album)];return!!i&&!!s&&(i.startsWith(s)||s.startsWith(i))}function Ki(t,e,{added:i,at:s},o,a){return i&&Number.isInteger(s)&&o.length===s+i&&a.state===(0===s&&"playing"===e?"idle":e)?Wi(t,o[s])?{play:s}:"song"===t.kind&&1===s&&Wi(t,o[0])?"playing"===a.state&&0===a.position?{}:{play:0}:null:null}const Yi="albums://",Xi=(t,e)=>`${Yi}${encodeURIComponent(t)}/${encodeURIComponent(e)}`;function Ji(t){if("string"!=typeof t||!t.startsWith(Yi))return null;const e=t.slice(9).split("/");if(2!==e.length||!e[0]||!e[1])return null;try{const[t,i]=e.map(decodeURIComponent);return{artist:t,title:i}}catch{return null}}const ts=t=>/^\/?(?:music-library|mnt|NAS|USB|INTERNAL)\/./.test(t?.uri||"")&&(!t.service||"mpd"===t.service),es=t=>String(t||"").replace(/^\//,"").replace(/^(?:music-library|mnt)\//,""),is=t=>((t?.response?.navigation||t?.navigation)?.lists||[]).flatMap(t=>t?.items||[]),ss=(t,e)=>is(t).some(t=>t&&es(t.uri)===es(e));const os={"mdi:account-music":"M11,14C12,14 13.05,14.16 14.2,14.44C13.39,15.31 13,16.33 13,17.5C13,18.39 13.25,19.23 13.78,20H3V18C3,16.81 3.91,15.85 5.74,15.12C7.57,14.38 9.33,14 11,14M11,12C9.92,12 9,11.61 8.18,10.83C7.38,10.05 7,9.11 7,8C7,6.92 7.38,6 8.18,5.18C9,4.38 9.92,4 11,4C12.11,4 13.05,4.38 13.83,5.18C14.61,6 15,6.92 15,8C15,9.11 14.61,10.05 13.83,10.83C13.05,11.61 12.11,12 11,12M18.5,10H20L22,10V12H20V17.5A2.5,2.5 0 0,1 17.5,20A2.5,2.5 0 0,1 15,17.5A2.5,2.5 0 0,1 17.5,15C17.86,15 18.19,15.07 18.5,15.21V10Z","mdi:album":"M12,11A1,1 0 0,0 11,12A1,1 0 0,0 12,13A1,1 0 0,0 13,12A1,1 0 0,0 12,11M12,16.5C9.5,16.5 7.5,14.5 7.5,12C7.5,9.5 9.5,7.5 12,7.5C14.5,7.5 16.5,9.5 16.5,12C16.5,14.5 14.5,16.5 12,16.5M12,2A10,10 0 0,0 2,12A10,10 0 0,0 12,22A10,10 0 0,0 22,12A10,10 0 0,0 12,2Z","mdi:arrow-left":"M20,11V13H8L13.5,18.5L12.08,19.92L4.16,12L12.08,4.08L13.5,5.5L8,11H20Z","mdi:check":"M21,7L9,19L3.5,13.5L4.91,12.09L9,16.17L19.59,5.59L21,7Z","mdi:chevron-down":"M7.41,8.58L12,13.17L16.59,8.58L18,10L12,16L6,10L7.41,8.58Z","mdi:chevron-right":"M8.59,16.58L13.17,12L8.59,7.41L10,6L16,12L10,18L8.59,16.58Z","mdi:close":"M19,6.41L17.59,5L12,10.59L6.41,5L5,6.41L10.59,12L5,17.59L6.41,19L12,13.41L17.59,19L19,17.59L13.41,12L19,6.41Z","mdi:cog":"M12,15.5A3.5,3.5 0 0,1 8.5,12A3.5,3.5 0 0,1 12,8.5A3.5,3.5 0 0,1 15.5,12A3.5,3.5 0 0,1 12,15.5M19.43,12.97C19.47,12.65 19.5,12.33 19.5,12C19.5,11.67 19.47,11.34 19.43,11L21.54,9.37C21.73,9.22 21.78,8.95 21.66,8.73L19.66,5.27C19.54,5.05 19.27,4.96 19.05,5.05L16.56,6.05C16.04,5.66 15.5,5.32 14.87,5.07L14.5,2.42C14.46,2.18 14.25,2 14,2H10C9.75,2 9.54,2.18 9.5,2.42L9.13,5.07C8.5,5.32 7.96,5.66 7.44,6.05L4.95,5.05C4.73,4.96 4.46,5.05 4.34,5.27L2.34,8.73C2.21,8.95 2.27,9.22 2.46,9.37L4.57,11C4.53,11.34 4.5,11.67 4.5,12C4.5,12.33 4.53,12.65 4.57,12.97L2.46,14.63C2.27,14.78 2.21,15.05 2.34,15.27L4.34,18.73C4.46,18.95 4.73,19.03 4.95,18.95L7.44,17.94C7.96,18.34 8.5,18.68 9.13,18.93L9.5,21.58C9.54,21.82 9.75,22 10,22H14C14.25,22 14.46,21.82 14.5,21.58L14.87,18.93C15.5,18.67 16.04,18.34 16.56,17.94L19.05,18.95C19.27,19.03 19.54,18.95 19.66,18.73L21.66,15.27C21.78,15.05 21.73,14.78 21.54,14.63L19.43,12.97Z","mdi:content-save-outline":"M17 3H5C3.89 3 3 3.9 3 5V19C3 20.1 3.89 21 5 21H19C20.1 21 21 20.1 21 19V7L17 3M19 19H5V5H16.17L19 7.83V19M12 12C10.34 12 9 13.34 9 15S10.34 18 12 18 15 16.66 15 15 13.66 12 12 12M6 6H15V10H6V6Z","mdi:creation":"M19,1L17.74,3.75L15,5L17.74,6.26L19,9L20.25,6.26L23,5L20.25,3.75M9,4L6.5,9.5L1,12L6.5,14.5L9,20L11.5,14.5L17,12L11.5,9.5M19,15L17.74,17.74L15,19L17.74,20.25L19,23L20.25,20.25L23,19L20.25,17.74","mdi:delete-outline":"M6,19A2,2 0 0,0 8,21H16A2,2 0 0,0 18,19V7H6V19M8,9H16V19H8V9M15.5,4L14.5,3H9.5L8.5,4H5V6H19V4H15.5Z","mdi:dots-horizontal":"M16,12A2,2 0 0,1 18,10A2,2 0 0,1 20,12A2,2 0 0,1 18,14A2,2 0 0,1 16,12M10,12A2,2 0 0,1 12,10A2,2 0 0,1 14,12A2,2 0 0,1 12,14A2,2 0 0,1 10,12M4,12A2,2 0 0,1 6,10A2,2 0 0,1 8,12A2,2 0 0,1 6,14A2,2 0 0,1 4,12Z","mdi:dots-vertical":"M12,16A2,2 0 0,1 14,18A2,2 0 0,1 12,20A2,2 0 0,1 10,18A2,2 0 0,1 12,16M12,10A2,2 0 0,1 14,12A2,2 0 0,1 12,14A2,2 0 0,1 10,12A2,2 0 0,1 12,10M12,4A2,2 0 0,1 14,6A2,2 0 0,1 12,8A2,2 0 0,1 10,6A2,2 0 0,1 12,4Z","mdi:drag-horizontal-variant":"M21 11H3V9H21V11M21 13H3V15H21V13Z","mdi:equalizer":"M10,20H14V4H10V20M4,20H8V12H4V20M16,9V20H20V9H16Z","mdi:folder-music":"M22 8V11H16.5V16.11C14.66 16.53 13.26 18.09 13.04 20H4C2.9 20 2 19.11 2 18V6C2 4.89 2.89 4 4 4H10L12 6H20C21.1 6 22 6.89 22 8M18.5 13V18.21C18.19 18.07 17.86 18 17.5 18C16.12 18 15 19.12 15 20.5S16.12 23 17.5 23 20 21.88 20 20.5V15H22V13H18.5Z","mdi:folder-open-outline":"M6.1,10L4,18V8H21A2,2 0 0,0 19,6H12L10,4H4A2,2 0 0,0 2,6V18A2,2 0 0,0 4,20H19C19.9,20 20.7,19.4 20.9,18.5L23.2,10H6.1M19,18H6L7.6,12H20.6L19,18Z","mdi:heart":"M12,21.35L10.55,20.03C5.4,15.36 2,12.27 2,8.5C2,5.41 4.42,3 7.5,3C9.24,3 10.91,3.81 12,5.08C13.09,3.81 14.76,3 16.5,3C19.58,3 22,5.41 22,8.5C22,12.27 18.6,15.36 13.45,20.03L12,21.35Z","mdi:heart-off":"M1,4.27L2.28,3L20,20.72L18.73,22L15.18,18.44L13.45,20.03L12,21.35L10.55,20.03C5.4,15.36 2,12.27 2,8.5C2,7.55 2.23,6.67 2.63,5.9L1,4.27M7.5,3C9.24,3 10.91,3.81 12,5.08C13.09,3.81 14.76,3 16.5,3C19.58,3 22,5.41 22,8.5C22,11.07 20.42,13.32 17.79,15.97L5.27,3.45C5.95,3.16 6.7,3 7.5,3Z","mdi:heart-outline":"M12.1,18.55L12,18.65L11.89,18.55C7.14,14.24 4,11.39 4,8.5C4,6.5 5.5,5 7.5,5C9.04,5 10.54,6 11.07,7.36H12.93C13.46,6 14.96,5 16.5,5C18.5,5 20,6.5 20,8.5C20,11.39 16.86,14.24 12.1,18.55M16.5,3C14.76,3 13.09,3.81 12,5.08C10.91,3.81 9.24,3 7.5,3C4.42,3 2,5.41 2,8.5C2,12.27 5.4,15.36 10.55,20.03L12,21.35L13.45,20.03C18.6,15.36 22,12.27 22,8.5C22,5.41 19.58,3 16.5,3Z","mdi:help-circle":"M15.07,11.25L14.17,12.17C13.45,12.89 13,13.5 13,15H11V14.5C11,13.39 11.45,12.39 12.17,11.67L13.41,10.41C13.78,10.05 14,9.55 14,9C14,7.89 13.1,7 12,7A2,2 0 0,0 10,9H8A4,4 0 0,1 12,5A4,4 0 0,1 16,9C16,9.88 15.64,10.67 15.07,11.25M13,19H11V17H13M12,2A10,10 0 0,0 2,12A10,10 0 0,0 12,22A10,10 0 0,0 22,12C22,6.47 17.5,2 12,2Z","mdi:history":"M13.5,8H12V13L16.28,15.54L17,14.33L13.5,12.25V8M13,3A9,9 0 0,0 4,12H1L4.96,16.03L9,12H6A7,7 0 0,1 13,5A7,7 0 0,1 20,12A7,7 0 0,1 13,19C11.07,19 9.32,18.21 8.06,16.94L6.64,18.36C8.27,20 10.5,21 13,21A9,9 0 0,0 22,12A9,9 0 0,0 13,3","mdi:magnify":"M9.5,3A6.5,6.5 0 0,1 16,9.5C16,11.11 15.41,12.59 14.44,13.73L14.71,14H15.5L20.5,19L19,20.5L14,15.5V14.71L13.73,14.44C12.59,15.41 11.11,16 9.5,16A6.5,6.5 0 0,1 3,9.5A6.5,6.5 0 0,1 9.5,3M9.5,5C7,5 5,7 5,9.5C5,12 7,14 9.5,14C12,14 14,12 14,9.5C14,7 12,5 9.5,5Z","mdi:magnify-close":"M9,2A7,7 0 0,1 16,9C16,10.5 15.5,12 14.61,13.19L15.41,14H16L22,20L20,22L14,16V15.41L13.19,14.61C12,15.5 10.5,16 9,16A7,7 0 0,1 2,9A7,7 0 0,1 9,2M11.12,5.46L9,7.59L6.88,5.46L5.46,6.88L7.59,9L5.46,11.12L6.88,12.54L9,10.41L11.12,12.54L12.54,11.12L10.41,9L12.54,6.88L11.12,5.46Z","mdi:menu":"M3,6H21V8H3V6M3,11H21V13H3V11M3,16H21V18H3V16Z","mdi:minus":"M19,13H5V11H19V13Z","mdi:music-box":"M16,9H13V14.5A2.5,2.5 0 0,1 10.5,17A2.5,2.5 0 0,1 8,14.5A2.5,2.5 0 0,1 10.5,12C11.07,12 11.58,12.19 12,12.5V7H16M19,3H5A2,2 0 0,0 3,5V19A2,2 0 0,0 5,21H19A2,2 0 0,0 21,19V5A2,2 0 0,0 19,3Z","mdi:music-box-multiple-outline":"M20,2H8A2,2 0 0,0 6,4V16A2,2 0 0,0 8,18H20A2,2 0 0,0 22,16V4A2,2 0 0,0 20,2M20,16H8V4H20M12.5,15A2.5,2.5 0 0,0 15,12.5V7H18V5H14V10.5C13.58,10.19 13.07,10 12.5,10A2.5,2.5 0 0,0 10,12.5A2.5,2.5 0 0,0 12.5,15M4,6H2V20A2,2 0 0,0 4,22H18V20H4","mdi:music-note":"M12 3V13.55C11.41 13.21 10.73 13 10 13C7.79 13 6 14.79 6 17S7.79 21 10 21 14 19.21 14 17V7H18V3H12Z","mdi:music-note-off":"M4.27 3L3 4.27L12 13.27V13.55C11.41 13.21 10.73 13 10 13C7.79 13 6 14.79 6 17S7.79 21 10 21 14 19.21 14 17V15.27L19.73 21L21 19.73L4.27 3M14 7H18V3H12V8.18L14 10.18Z","mdi:open-in-new":"M14,3V5H17.59L7.76,14.83L9.17,16.24L19,6.41V10H21V3M19,19H5V5H12V3H5C3.89,3 3,3.9 3,5V19A2,2 0 0,0 5,21H19A2,2 0 0,0 21,19V12H19V19Z","mdi:pause":"M14,19H18V5H14M6,19H10V5H6V19Z","mdi:pin":"M16,12V4H17V2H7V4H8V12L6,14V16H11.2V22H12.8V16H18V14L16,12Z","mdi:pin-off":"M2,5.27L3.28,4L20,20.72L18.73,22L12.8,16.07V22H11.2V16H6V14L8,12V11.27L2,5.27M16,12L18,14V16H17.82L8,6.18V4H7V2H17V4H16V12Z","mdi:play":"M8,5.14V19.14L19,12.14L8,5.14Z","mdi:playlist-music":"M15,6H3V8H15V6M15,10H3V12H15V10M3,16H11V14H3V16M17,6V14.18C16.69,14.07 16.35,14 16,14A3,3 0 0,0 13,17A3,3 0 0,0 16,20A3,3 0 0,0 19,17V8H22V6H17Z","mdi:playlist-music-outline":"M15,6V8H3V6H15M15,10V12H3V10H15M3,16V14H11V16H3M17,6H22V8H19V17A3,3 0 0,1 16,20A3,3 0 0,1 13,17A3,3 0 0,1 16,14C16.35,14 16.69,14.07 17,14.18V6M16,16A1,1 0 0,0 15,17A1,1 0 0,0 16,18A1,1 0 0,0 17,17A1,1 0 0,0 16,16Z","mdi:playlist-plus":"M3 16H10V14H3M18 14V10H16V14H12V16H16V20H18V16H22V14M14 6H3V8H14M14 10H3V12H14V10Z","mdi:plus":"M19,13H13V19H11V13H5V11H11V5H13V11H19V13Z","mdi:podcast":"M17,18.25V21.5H7V18.25C7,16.87 9.24,15.75 12,15.75C14.76,15.75 17,16.87 17,18.25M12,5.5A6.5,6.5 0 0,1 18.5,12C18.5,13.25 18.15,14.42 17.54,15.41L16,14.04C16.32,13.43 16.5,12.73 16.5,12C16.5,9.5 14.5,7.5 12,7.5C9.5,7.5 7.5,9.5 7.5,12C7.5,12.73 7.68,13.43 8,14.04L6.46,15.41C5.85,14.42 5.5,13.25 5.5,12A6.5,6.5 0 0,1 12,5.5M12,1.5A10.5,10.5 0 0,1 22.5,12C22.5,14.28 21.77,16.39 20.54,18.11L19.04,16.76C19.96,15.4 20.5,13.76 20.5,12A8.5,8.5 0 0,0 12,3.5A8.5,8.5 0 0,0 3.5,12C3.5,13.76 4.04,15.4 4.96,16.76L3.46,18.11C2.23,16.39 1.5,14.28 1.5,12A10.5,10.5 0 0,1 12,1.5M12,9.5A2.5,2.5 0 0,1 14.5,12A2.5,2.5 0 0,1 12,14.5A2.5,2.5 0 0,1 9.5,12A2.5,2.5 0 0,1 12,9.5Z","mdi:radio":"M20,6A2,2 0 0,1 22,8V20A2,2 0 0,1 20,22H4A2,2 0 0,1 2,20V8C2,7.15 2.53,6.42 3.28,6.13L15.71,1L16.47,2.83L8.83,6H20M20,8H4V12H16V10H18V12H20V8M7,14A3,3 0 0,0 4,17A3,3 0 0,0 7,20A3,3 0 0,0 10,17A3,3 0 0,0 7,14Z","mdi:repeat":"M17,17H7V14L3,18L7,22V19H19V13H17M7,7H17V10L21,6L17,2V5H5V11H7V7Z","mdi:repeat-once":"M13,15V9H12L10,10V11H11.5V15M17,17H7V14L3,18L7,22V19H19V13H17M7,7H17V10L21,6L17,2V5H5V11H7V7Z","mdi:shuffle-variant":"M17,3L22.25,7.5L17,12L22.25,16.5L17,21V18H14.26L11.44,15.18L13.56,13.06L15.5,15H17V12L17,9H15.5L6.5,18H2V15H5.26L14.26,6H17V3M2,6H6.5L9.32,8.82L7.2,10.94L5.26,9H2V6Z","mdi:skip-next":"M16,18H18V6H16M6,18L14.5,12L6,6V18Z","mdi:skip-previous":"M6,18V6H8V18H6M9.5,12L18,6V18L9.5,12Z","mdi:speaker":"M12,12A3,3 0 0,0 9,15A3,3 0 0,0 12,18A3,3 0 0,0 15,15A3,3 0 0,0 12,12M12,20A5,5 0 0,1 7,15A5,5 0 0,1 12,10A5,5 0 0,1 17,15A5,5 0 0,1 12,20M12,4A2,2 0 0,1 14,6A2,2 0 0,1 12,8C10.89,8 10,7.1 10,6C10,4.89 10.89,4 12,4M17,2H7C5.89,2 5,2.89 5,4V20A2,2 0 0,0 7,22H17A2,2 0 0,0 19,20V4C19,2.89 18.1,2 17,2Z","mdi:speaker-multiple":"M14,10A3,3 0 0,0 11,13A3,3 0 0,0 14,16A3,3 0 0,0 17,13A3,3 0 0,0 14,10M14,18A5,5 0 0,1 9,13A5,5 0 0,1 14,8A5,5 0 0,1 19,13A5,5 0 0,1 14,18M14,2A2,2 0 0,1 16,4A2,2 0 0,1 14,6A2,2 0 0,1 12,4A2,2 0 0,1 14,2M19,0H9A2,2 0 0,0 7,2V18A2,2 0 0,0 9,20H19A2,2 0 0,0 21,18V2A2,2 0 0,0 19,0M5,22H17V24H5A2,2 0 0,1 3,22V4H5","mdi:spotify":"M17.9,10.9C14.7,9 9.35,8.8 6.3,9.75C5.8,9.9 5.3,9.6 5.15,9.15C5,8.65 5.3,8.15 5.75,8C9.3,6.95 15.15,7.15 18.85,9.35C19.3,9.6 19.45,10.2 19.2,10.65C18.95,11 18.35,11.15 17.9,10.9M17.8,13.7C17.55,14.05 17.1,14.2 16.75,13.95C14.05,12.3 9.95,11.8 6.8,12.8C6.4,12.9 5.95,12.7 5.85,12.3C5.75,11.9 5.95,11.45 6.35,11.35C10,10.25 14.5,10.8 17.6,12.7C17.9,12.85 18.05,13.35 17.8,13.7M16.6,16.45C16.4,16.75 16.05,16.85 15.75,16.65C13.4,15.2 10.45,14.9 6.95,15.7C6.6,15.8 6.3,15.55 6.2,15.25C6.1,14.9 6.35,14.6 6.65,14.5C10.45,13.65 13.75,14 16.35,15.6C16.7,15.75 16.75,16.15 16.6,16.45M12,2A10,10 0 0,0 2,12A10,10 0 0,0 12,22A10,10 0 0,0 22,12A10,10 0 0,0 12,2Z","mdi:view-grid":"M3,11H11V3H3M3,21H11V13H3M13,21H21V13H13M13,3V11H21V3","mdi:view-list":"M9,5V9H21V5M9,19H21V15H9M9,14H21V10H9M4,9H8V5H4M4,19H8V15H4M4,14H8V10H4V14Z","mdi:volume-high":"M14,3.23V5.29C16.89,6.15 19,8.83 19,12C19,15.17 16.89,17.84 14,18.7V20.77C18,19.86 21,16.28 21,12C21,7.72 18,4.14 14,3.23M16.5,12C16.5,10.23 15.5,8.71 14,7.97V16C15.5,15.29 16.5,13.76 16.5,12M3,9V15H7L12,20V4L7,9H3Z","mdi:volume-mute":"M3,9H7L12,4V20L7,15H3V9M16.59,12L14,9.41L15.41,8L18,10.59L20.59,8L22,9.41L19.41,12L22,14.59L20.59,16L18,13.41L15.41,16L14,14.59L16.59,12Z","mdi:youtube":"M10,15L15.19,12L10,9V15M21.56,7.17C21.69,7.64 21.78,8.27 21.84,9.07C21.91,9.87 21.94,10.56 21.94,11.16L22,12C22,14.19 21.84,15.8 21.56,16.83C21.31,17.73 20.73,18.31 19.83,18.56C19.36,18.69 18.5,18.78 17.18,18.84C15.88,18.91 14.69,18.94 13.59,18.94L12,19C7.81,19 5.2,18.84 4.17,18.56C3.27,18.31 2.69,17.73 2.44,16.83C2.31,16.36 2.22,15.73 2.16,14.93C2.09,14.13 2.06,13.44 2.06,12.84L2,12C2,9.81 2.16,8.2 2.44,7.17C2.69,6.27 3.27,5.69 4.17,5.44C4.64,5.31 5.5,5.22 6.82,5.16C8.12,5.09 9.31,5.06 10.41,5.06L12,5C16.19,5 18.8,5.16 19.83,5.44C20.73,5.69 21.31,6.27 21.56,7.17Z"};class as extends rt{static get properties(){return{icon:{type:String}}}static get styles(){return a`
      :host {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: var(--mdc-icon-size, 24px);
        height: var(--mdc-icon-size, 24px);
        vertical-align: middle;
        line-height: 0;
      }

      svg {
        width: 100%;
        height: 100%;
        fill: currentColor;
      }
    `}render(){const t=os[this.icon];return t?B`
      <svg viewBox="0 0 24 24" focusable="false" aria-hidden="true">
        <path d="${t}"></path>
      </svg>
    `:(this.icon&&!as._warned.has(this.icon)&&(as._warned.add(this.icon),console.warn(`[litgui-icon] No bundled path for "${this.icon}"`)),B`<svg viewBox="0 0 24 24" aria-hidden="true"></svg>`)}}as._warned=new Set,customElements.define("litgui-icon",as);const rs=[{key:"now-playing",label:"Now Playing"},{key:"browse",label:"Browse"},{key:"playlists",label:"Playlists"},{key:"favorites",label:"Favorites"}];customElements.define("volumio-top-bar",class extends rt{static get properties(){return{activeView:{type:String,attribute:"active-view"},breadcrumb:{type:Array},showBackButton:{type:Boolean,attribute:"show-back-button"},narrow:{type:Boolean},mobile:{type:Boolean},searchQuery:{type:String,attribute:"search-query"},devices:{type:Array},activeDeviceId:{type:String,attribute:"active-device-id"},_searchValue:{type:String,state:!0},_searchFocused:{type:Boolean,state:!0},_deviceMenuOpen:{type:Boolean,state:!0},_mobileSearchOpen:{type:Boolean,state:!0}}}static get styles(){return a`
      :host {
        display: block;
        position: relative;
        z-index: 100;
      }

      .topbar {
        display: flex;
        align-items: center;
        height: var(--volumio-topbar-height, 48px);
        padding: 0 var(--volumio-space-sm, 8px);
        background: var(--card-background-color, #1e1e1e);
        border-bottom: 1px solid var(--divider-color, rgba(255,255,255,0.12));
        gap: var(--volumio-space-xs, 4px);
      }

      .icon-btn {
        width: 40px;
        height: 40px;
        border-radius: 8px;
        border: none;
        background: transparent;
        color: var(--primary-text-color);
        cursor: pointer;
        display: flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
        padding: 0;
      }

      .icon-btn:hover {
        background: var(--divider-color, rgba(255,255,255,0.08));
      }

      litgui-icon {
        --mdc-icon-size: 24px;
      }

      .tabs {
        display: flex;
        gap: 2px;
        flex-shrink: 0;
      }

      .tab {
        padding: 6px 14px;
        border-radius: 6px;
        border: none;
        background: transparent;
        color: var(--secondary-text-color, #aaa);
        font-size: 14px;
        font-weight: 500;
        cursor: pointer;
        transition: background 0.15s, color 0.15s;
        white-space: nowrap;
      }

      .tab:hover {
        background: var(--divider-color, rgba(255,255,255,0.08));
        color: var(--primary-text-color);
      }

      .tab.active {
        background: var(--primary-color, #03a9f4);
        color: #fff;
      }

      .spacer {
        flex: 1;
      }

      .search-field {
        display: flex;
        align-items: center;
        background: var(--primary-background-color, #121212);
        border: 1px solid var(--divider-color, rgba(255,255,255,0.12));
        border-radius: 20px;
        padding: 0 12px;
        height: 34px;
        min-width: 180px;
        max-width: 300px;
        flex-shrink: 1;
        gap: 6px;
        cursor: text;
      }

      .search-field litgui-icon {
        --mdc-icon-size: 18px;
        color: var(--secondary-text-color);
        flex-shrink: 0;
      }

      .search-field input {
        flex: 1;
        border: none;
        background: transparent;
        color: var(--primary-text-color);
        font-size: 13px;
        outline: none;
        min-width: 0;
      }

      .search-field input::placeholder {
        color: var(--secondary-text-color, #888);
      }

      .search-field input:disabled {
        opacity: 0.6;
        cursor: not-allowed;
      }

      .search-clear {
        width: 20px;
        height: 20px;
        border-radius: 50%;
        border: none;
        background: var(--secondary-text-color, #888);
        color: var(--primary-background-color, #121212);
        cursor: pointer;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 0;
        flex-shrink: 0;
        font-size: 12px;
        font-weight: 700;
        line-height: 1;
      }

      .search-clear:hover {
        background: var(--primary-text-color);
      }

      .recent-searches {
        position: absolute;
        top: 100%;
        right: 0;
        left: 0;
        margin: 0 var(--volumio-space-sm, 8px);
        background: var(--card-background-color, #1e1e1e);
        border: 1px solid var(--divider-color, rgba(255, 255, 255, 0.12));
        border-radius: 8px;
        box-shadow: 0 4px 16px rgba(0, 0, 0, 0.4);
        padding: var(--volumio-space-sm, 8px);
        z-index: 110;
        max-width: 320px;
        margin-left: auto;
      }

      .recent-label {
        font-size: 11px;
        font-weight: 600;
        text-transform: uppercase;
        letter-spacing: 0.5px;
        color: var(--secondary-text-color);
        padding: 4px 8px;
      }

      .recent-chips {
        display: flex;
        flex-wrap: wrap;
        gap: 4px;
        padding: 4px;
      }

      .recent-chip {
        padding: 4px 12px;
        border-radius: 14px;
        border: 1px solid var(--divider-color, rgba(255, 255, 255, 0.12));
        background: transparent;
        color: var(--primary-text-color);
        font-size: 13px;
        cursor: pointer;
        transition: background 0.15s;
      }

      .recent-chip:hover {
        background: var(--divider-color, rgba(255, 255, 255, 0.08));
      }

      .breadcrumb-row {
        display: flex;
        align-items: center;
        height: var(--volumio-breadcrumb-height, 32px);
        padding: 0 var(--volumio-space-md, 16px);
        background: var(--card-background-color, #1e1e1e);
        border-bottom: 1px solid var(--divider-color, rgba(255,255,255,0.06));
        font-size: 13px;
        color: var(--secondary-text-color);
        gap: 4px;
        overflow: hidden;
      }

      .device-selector {
        position: relative;
        flex-shrink: 0;
      }

      .device-menu {
        position: absolute;
        top: calc(100% + 4px);
        right: 0;
        min-width: 200px;
        background: var(--card-background-color, #1e1e1e);
        border: 1px solid var(--divider-color, rgba(255,255,255,0.12));
        border-radius: 8px;
        box-shadow: 0 4px 16px rgba(0,0,0,0.4);
        padding: 4px;
        z-index: 110;
      }

      .device-menu-item {
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 8px 12px;
        border: none;
        background: transparent;
        color: var(--primary-text-color);
        width: 100%;
        text-align: left;
        font-size: 13px;
        cursor: pointer;
        border-radius: 6px;
      }

      .device-menu-item:hover {
        background: var(--divider-color, rgba(255,255,255,0.08));
      }

      .device-menu-item.active {
        font-weight: 600;
      }

      .device-menu-item litgui-icon {
        --mdc-icon-size: 18px;
        color: var(--primary-color, #03a9f4);
        flex-shrink: 0;
      }

      .device-menu-item .device-menu-spacer {
        width: 18px;
        flex-shrink: 0;
      }

      .device-menu-item .device-menu-name {
        flex: 1;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }

      .breadcrumb-segment {
        cursor: pointer;
        color: var(--secondary-text-color);
        text-decoration: none;
        white-space: nowrap;
      }

      .breadcrumb-segment:hover {
        color: var(--primary-text-color);
        text-decoration: underline;
      }

      .breadcrumb-segment.current {
        color: var(--primary-text-color);
        font-weight: 600;
        cursor: default;
      }

      .breadcrumb-segment.current:hover {
        text-decoration: none;
      }

      .breadcrumb-sep {
        color: var(--secondary-text-color);
        opacity: 0.5;
        flex-shrink: 0;
      }

      @media (max-width: 768px) {
        .search-field {
          min-width: 120px;
        }
        .tab {
          padding: 6px 10px;
          font-size: 13px;
        }
      }

      /* ── Mobile top-bar (T48 Phase 1b) ─────────── */
      .topbar.mobile {
        display: flex;
        align-items: center;
        height: var(--volumio-topbar-height, 48px);
        padding: 0 var(--volumio-space-sm, 8px);
        background: var(--card-background-color, #1e1e1e);
        border-bottom: 1px solid var(--divider-color, rgba(255, 255, 255, 0.12));
        gap: var(--volumio-space-xs, 4px);
      }

      .topbar.mobile .icon-btn {
        width: 44px;
        height: 44px;
      }

      .mobile-quick-btn {
        display: flex;
        align-items: center;
        gap: 6px;
        min-height: 44px;
        padding: 0 12px;
        border: none;
        background: transparent;
        color: var(--primary-text-color);
        font-size: 14px;
        font-weight: 500;
        cursor: pointer;
        border-radius: 8px;
        white-space: nowrap;
      }
      .mobile-quick-btn:hover {
        background: var(--divider-color, rgba(255, 255, 255, 0.08));
      }
      .mobile-quick-btn.active {
        color: var(--primary-color, #03a9f4);
      }
      .mobile-quick-btn litgui-icon {
        --mdc-icon-size: 22px;
      }

      .mobile-search-row {
        display: flex;
        flex-direction: column;
        gap: 8px;
        padding: 8px 12px;
        background: var(--card-background-color, #1e1e1e);
        border-bottom: 1px solid var(--divider-color, rgba(255, 255, 255, 0.12));
      }

      .mobile-search-row .search-field {
        height: 44px;
        min-width: 0;
        max-width: none;
        flex: 1;
        border-radius: 22px;
        padding: 0 14px;
      }

      .mobile-search-row .search-field input {
        font-size: 16px; /* prevent iOS zoom-on-focus */
      }

      .mobile-search-row .search-clear {
        width: 32px;
        height: 32px;
        font-size: 14px;
      }

      .mobile-recent {
        padding: 4px 0;
      }

      .mobile-recent .recent-label {
        font-size: 11px;
        font-weight: 600;
        text-transform: uppercase;
        letter-spacing: 0.5px;
        color: var(--secondary-text-color);
        padding: 4px 4px;
      }

      .mobile-recent .recent-chips {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
        padding: 4px 0;
      }

      .mobile-recent .recent-chip {
        min-height: 44px;
        padding: 8px 16px;
        border-radius: 22px;
        border: 1px solid var(--divider-color, rgba(255, 255, 255, 0.12));
        background: transparent;
        color: var(--primary-text-color);
        font-size: 14px;
        cursor: pointer;
      }
      .mobile-recent .recent-chip:hover {
        background: var(--divider-color, rgba(255, 255, 255, 0.08));
      }
    `}constructor(){super(),this.activeView="now-playing",this.breadcrumb=[],this.showBackButton=!1,this.narrow=!1,this.mobile=!1,this.searchQuery="",this.devices=[],this.activeDeviceId="",this._searchValue="",this._searchFocused=!1,this._deviceMenuOpen=!1,this._mobileSearchOpen=!1,this._debounceTimer=null;let t=[];try{t=JSON.parse(St("volumio-recent-searches","[]")),Array.isArray(t)||(t=[])}catch{t=[]}this._recentSearches=t,this._onDocClick=this._onDocClick.bind(this)}connectedCallback(){super.connectedCallback(),document.addEventListener("click",this._onDocClick)}disconnectedCallback(){super.disconnectedCallback(),document.removeEventListener("click",this._onDocClick)}_onDocClick(t){if(!this._deviceMenuOpen)return;(t.composedPath?t.composedPath():[]).includes(this)||(this._deviceMenuOpen=!1)}render(){return this.mobile?this._renderMobile():B`
      <div class="topbar">
        <button
          class="icon-btn"
          @click=${this._toggleNav}
          title="Toggle navigation"
          aria-label="Toggle navigation sidebar"
        >
          <litgui-icon icon="mdi:menu"></litgui-icon>
        </button>

        ${this.showBackButton?B`
          <button
            class="icon-btn"
            @click=${this._goBack}
            title="Back"
            aria-label="Go back"
          >
            <litgui-icon icon="mdi:arrow-left"></litgui-icon>
          </button>
        `:""}

        <div class="tabs">
          ${rs.map(t=>B`
            <button
              class="tab ${this.activeView===t.key?"active":""}"
              @click=${()=>this._navigate(t.key)}
            >
              ${t.label}
            </button>
          `)}
        </div>

        <div class="spacer"></div>

        <div class="search-field" @click=${this._focusSearch} title="Search music">
          <litgui-icon icon="mdi:magnify"></litgui-icon>
          <input
            type="text"
            placeholder="Search..."
            aria-label="Search music"
            .value=${this._searchValue}
            @input=${this._onSearchInput}
            @focus=${this._onSearchFieldFocus}
            @blur=${this._onSearchFieldBlur}
            @keydown=${this._onSearchKeydown}
          />
          ${this._searchValue?B`
            <button class="search-clear" @click=${this._clearSearch} title="Clear search" aria-label="Clear search">✕</button>
          `:""}
        </div>

        ${this._searchFocused&&!this._searchValue&&this._recentSearches.length>0?B`
          <div class="recent-searches">
            <div class="recent-label">Recent</div>
            <div class="recent-chips">
              ${this._recentSearches.slice(0,10).map(t=>B`
                <button class="recent-chip" @mousedown=${e=>{e.preventDefault(),this._useRecentSearch(t)}}>${t}</button>
              `)}
            </div>
          </div>
        `:""}

        <button
          class="icon-btn"
          @click=${this._toggleQueue}
          title="Toggle queue"
          aria-label="Toggle queue panel"
        >
          <litgui-icon icon="mdi:playlist-music"></litgui-icon>
        </button>

        ${this._renderDeviceSelector()}
      </div>

      ${this.breadcrumb.length>0?this._renderBreadcrumb():""}
    `}_renderMobile(){return B`
      <div class="topbar mobile">
        <button
          class="icon-btn"
          @click=${this._toggleNav}
          title="Toggle navigation"
          aria-label="Toggle navigation sidebar"
        >
          <litgui-icon icon="mdi:menu"></litgui-icon>
        </button>

        <button
          class="mobile-quick-btn ${"now-playing"===this.activeView?"active":""}"
          @click=${()=>this._navigate("now-playing")}
          title="Now Playing"
          aria-label="Now Playing"
        >
          <litgui-icon icon="mdi:music-note"></litgui-icon>
          <span>Now Playing</span>
        </button>

        <div class="spacer"></div>

        <button
          class="icon-btn"
          @click=${this._toggleMobileSearch}
          title="Search"
          aria-label="Toggle search"
          aria-expanded=${this._mobileSearchOpen?"true":"false"}
        >
          <litgui-icon icon="mdi:magnify"></litgui-icon>
        </button>

        <button
          class="icon-btn"
          @click=${this._toggleQueue}
          title="Toggle queue"
          aria-label="Toggle queue panel"
        >
          <litgui-icon icon="mdi:playlist-music"></litgui-icon>
        </button>
      </div>

      ${this._mobileSearchOpen?B`
        <div class="mobile-search-row">
          <div class="search-field" @click=${this._focusSearch}>
            <litgui-icon icon="mdi:magnify"></litgui-icon>
            <input
              type="text"
              placeholder="Search..."
              aria-label="Search music"
              .value=${this._searchValue}
              @input=${this._onSearchInput}
              @focus=${this._onSearchFieldFocus}
              @blur=${this._onSearchFieldBlur}
              @keydown=${this._onSearchKeydown}
            />
            <button
              class="search-clear"
              @click=${()=>{this._clearSearch(),this._mobileSearchOpen=!1}}
              title="Close search"
              aria-label="Close search"
            >✕</button>
          </div>
          ${!this._searchValue&&this._recentSearches.length>0?B`
            <div class="mobile-recent">
              <div class="recent-label">Recent</div>
              <div class="recent-chips">
                ${this._recentSearches.slice(0,10).map(t=>B`
                  <button
                    class="recent-chip"
                    @mousedown=${e=>{e.preventDefault(),this._useRecentSearch(t),this._mobileSearchOpen=!1}}
                  >${t}</button>
                `)}
              </div>
            </div>
          `:""}
        </div>
      `:""}
    `}_toggleMobileSearch(){const t=!this._mobileSearchOpen;this._mobileSearchOpen=t,t&&this.updateComplete.then(()=>{const t=this.shadowRoot?.querySelector(".mobile-search-row .search-field input");t&&t.focus()})}_renderDeviceSelector(){const t=Array.isArray(this.devices)?this.devices:[];if(t.length<=1)return"";const e=t.find(t=>t.config_entry_id===this.activeDeviceId)||t[0],i=e?.name||"Device";return B`
      <div class="device-selector">
        <button
          class="icon-btn"
          @click=${this._toggleDeviceMenu}
          title="Device: ${i} — switch"
          aria-label="Switch Volumio device (current: ${i})"
          aria-haspopup="listbox"
          aria-expanded=${this._deviceMenuOpen?"true":"false"}
        >
          <litgui-icon icon="mdi:speaker-multiple"></litgui-icon>
        </button>
        ${this._deviceMenuOpen?B`
          <div class="device-menu" role="listbox">
            ${t.map(t=>{const e=t.config_entry_id===this.activeDeviceId;return B`
                <button
                  class="device-menu-item ${e?"active":""}"
                  role="option"
                  aria-selected=${e?"true":"false"}
                  @click=${()=>this._selectDevice(t.config_entry_id)}
                >
                  ${e?B`<litgui-icon icon="mdi:check"></litgui-icon>`:B`<span class="device-menu-spacer"></span>`}
                  <span class="device-menu-name">${t.name||t.config_entry_id}</span>
                </button>
              `})}
          </div>
        `:""}
      </div>
    `}_toggleDeviceMenu(t){t.stopPropagation(),this._deviceMenuOpen=!this._deviceMenuOpen}_selectDevice(t){this._deviceMenuOpen=!1,t!==this.activeDeviceId&&this.dispatchEvent(new CustomEvent("volumio-device-change",{detail:{config_entry_id:t},bubbles:!0,composed:!0}))}_renderBreadcrumb(){const t=this.breadcrumb,e=t.length>5?[t[0],{label:"...",path:null},...t.slice(-3)]:t;return B`
      <div class="breadcrumb-row">
        ${e.map((t,i)=>{const s=i===e.length-1;return B`
            ${i>0?B`<span class="breadcrumb-sep"><litgui-icon icon="mdi:chevron-right" style="--mdc-icon-size:14px"></litgui-icon></span>`:""}
            <span
              class="breadcrumb-segment ${s?"current":""}"
              @click=${()=>!s&&null!=t.path&&this._navigate(t.path)}
            >${t.label}</span>
          `})}
      </div>
    `}_navigate(t){this.dispatchEvent(new CustomEvent("volumio-navigate",{detail:{view:t},bubbles:!0,composed:!0}))}_toggleNav(){this.dispatchEvent(new CustomEvent("volumio-toggle-nav",{bubbles:!0,composed:!0}))}_toggleQueue(){this.dispatchEvent(new CustomEvent("volumio-toggle-queue",{bubbles:!0,composed:!0}))}_goBack(){this.dispatchEvent(new CustomEvent("volumio-back",{bubbles:!0,composed:!0}))}_focusSearch(){const t=this.shadowRoot.querySelector(".search-field input");t&&t.focus()}_onSearchFieldFocus(){this._searchFocused=!0}_onSearchFieldBlur(){setTimeout(()=>{this._searchFocused=!1},200)}_onSearchInput(t){this._searchValue=t.target.value,clearTimeout(this._debounceTimer),this._searchValue.trim().length<2?0===this._searchValue.trim().length&&this.dispatchEvent(new CustomEvent("volumio-search-clear",{bubbles:!0,composed:!0})):this._debounceTimer=setTimeout(()=>{this._executeSearch(this._searchValue.trim())},300)}_onSearchKeydown(t){"Escape"===t.key?(this._clearSearch(),t.target.blur()):"Enter"===t.key&&(clearTimeout(this._debounceTimer),this._searchValue.trim().length>=2&&this._executeSearch(this._searchValue.trim()))}_executeSearch(t){this._recentSearches=[t,...this._recentSearches.filter(e=>e!==t)].slice(0,10),At("volumio-recent-searches",JSON.stringify(this._recentSearches)),this.dispatchEvent(new CustomEvent("volumio-search",{detail:{query:t},bubbles:!0,composed:!0}))}_clearSearch(){this._searchValue="",clearTimeout(this._debounceTimer),this.dispatchEvent(new CustomEvent("volumio-search-clear",{bubbles:!0,composed:!0}))}_useRecentSearch(t){this._searchValue=t,this._searchFocused=!1,this._executeSearch(t)}_onSearchFocus(){this.dispatchEvent(new CustomEvent("volumio-search-focus",{bubbles:!0,composed:!0}))}});const ns=1,ls=2,cs=3,ds=4,us=t=>(...e)=>({_$litDirective$:t,values:e});let hs=class{constructor(t){}get _$AU(){return this._$AM._$AU}_$AT(t,e,i){this._$Ct=t,this._$AM=e,this._$Ci=i}_$AS(t,e){return this.update(t,e)}update(t,e){return this.render(...e)}};class ps extends hs{constructor(t){if(super(t),this.it=j,t.type!==ls)throw Error(this.constructor.directiveName+"() can only be used in child bindings")}render(t){if(t===j||null==t)return this._t=void 0,this.it=t;if(t===N)return t;if("string"!=typeof t)throw Error(this.constructor.directiveName+"() called with a non-string value");if(t===this.it)return this._t;this.it=t;const e=[t];return e.raw=e,this._t={_$litType$:this.constructor.resultType,strings:e,values:[]}}}ps.directiveName="unsafeHTML",ps.resultType=1;const ms=us(ps),vs=[{key:"favorites",label:"Favorites",icon:"mdi:heart"},{key:"playlists",label:"Playlists",icon:"mdi:playlist-music-outline"},{key:"history",label:"History",icon:"mdi:history"}],gs={music_service:"mdi:music-box",mpd:"mdi:folder-music",webradio:"mdi:radio",podcast:"mdi:podcast"};customElements.define("volumio-left-nav",class extends rt{static get properties(){return{sources:{type:Array},activeSource:{type:String,attribute:"active-source"},mode:{type:String},activeView:{type:String,attribute:"active-view"},standalone:{type:Boolean},devices:{type:Boolean}}}static get styles(){return a`
      :host {
        display: block;
        height: 100%;
      }

      /* ── Pinned nav ──────────────────────────────── */
      .nav {
        display: flex;
        flex-direction: column;
        height: 100%;
        background: var(--card-background-color, #1e1e1e);
        border-right: 1px solid var(--divider-color, rgba(255,255,255,0.08));
        overflow: hidden;
      }

      .nav.pinned {
        width: var(--volumio-nav-width-pinned, 240px);
      }

      .nav.collapsed {
        width: var(--volumio-nav-width-collapsed, 56px);
      }

      .nav.flyout {
        width: var(--volumio-nav-width-pinned, 240px);
      }

      .nav-scroll {
        flex: 1;
        overflow-y: auto;
        overflow-x: hidden;
        padding: var(--volumio-space-sm, 8px) 0;
      }

      .nav-section-label {
        padding: var(--volumio-space-md, 16px) var(--volumio-space-md, 16px) var(--volumio-space-xs, 4px);
        font-size: 11px;
        font-weight: 600;
        text-transform: uppercase;
        letter-spacing: 0.5px;
        color: var(--secondary-text-color, #888);
      }

      .nav-section-label.collapsed {
        display: none;
      }

      .nav-item {
        display: flex;
        align-items: center;
        height: 44px;
        padding: 0 var(--volumio-space-md, 16px);
        cursor: pointer;
        color: var(--primary-text-color);
        font-size: 14px;
        transition: background 0.15s;
        gap: 12px;
        text-decoration: none;
        border: none;
        background: none;
        width: 100%;
        text-align: left;
        position: relative;
      }

      .nav-item:hover {
        background: var(--divider-color, rgba(255,255,255,0.08));
      }

      .nav-item.active {
        color: var(--primary-color, #03a9f4);
      }

      .nav-item.active::before {
        content: "";
        position: absolute;
        left: 0;
        top: 8px;
        bottom: 8px;
        width: 3px;
        background: var(--primary-color, #03a9f4);
        border-radius: 0 2px 2px 0;
      }

      .nav-item litgui-icon {
        --mdc-icon-size: 22px;
        flex-shrink: 0;
        width: 24px;
      }

      .nav-item-label {
        flex: 1;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }

      .collapsed .nav-item {
        justify-content: center;
        padding: 0;
      }

      .collapsed .nav-item-label {
        display: none;
      }

      .collapsed .nav-item litgui-icon {
        margin: 0;
      }

      .nav-divider {
        height: 1px;
        background: var(--divider-color, rgba(255,255,255,0.08));
        margin: var(--volumio-space-sm, 8px) var(--volumio-space-md, 16px);
      }

      .nav-footer {
        border-top: 1px solid var(--divider-color, rgba(255,255,255,0.08));
        padding: var(--volumio-space-sm, 8px) 0;
      }

      .pin-btn {
        display: flex;
        align-items: center;
        justify-content: center;
        width: 100%;
        height: 36px;
        border: none;
        background: none;
        color: var(--secondary-text-color);
        cursor: pointer;
        font-size: 12px;
        gap: 6px;
      }

      .pin-btn:hover {
        color: var(--primary-text-color);
        background: var(--divider-color, rgba(255,255,255,0.08));
      }

      .pin-btn litgui-icon {
        --mdc-icon-size: 18px;
      }

      /* Collapsed: pin button icon only */
      .collapsed .pin-btn span {
        display: none;
      }

      /* ── Brand footer ──────────────── */
      .brand-link {
        display: flex;
        justify-content: center;
        align-items: center;
        padding: 6px 0 2px;
        opacity: 0.7;
        text-decoration: none;
      }

      .brand-link svg {
        width: 90px;
        height: auto;
        display: block;
      }

      .collapsed .brand-link {
        display: none;
      }
    `}constructor(){super(),this.sources=[],this.activeSource="",this.mode="pinned",this.activeView="",this.standalone=!1,this.devices=!1}render(){const t="collapsed"===this.mode;return B`
      <nav class="nav ${this.mode}" aria-label="Music sources">
        <div class="nav-scroll">
          <div class="nav-section-label ${t?"collapsed":""}">Sources</div>
          ${this.sources.map(t=>{const e=gs[t.plugin_name]||gs[t.plugin_type]||"mdi:music-box",i=this.activeSource===t.uri;return B`
              <button
                class="nav-item ${i?"active":""}"
                @click=${()=>this._selectSource(t)}
                title="${t.name}"
                aria-label="${t.name}"
              >
                <litgui-icon icon="${e}"></litgui-icon>
                <span class="nav-item-label">${t.name}</span>
              </button>
            `})}

          <div class="nav-divider"></div>
          <div class="nav-section-label ${t?"collapsed":""}">Shortcuts</div>

          ${(this.devices?[...vs,{key:"devices",label:"Zones",icon:"mdi:speaker"}]:vs).map(t=>B`
            <button
              class="nav-item ${this.activeView===t.key?"active":""}"
              @click=${()=>this._navigate(t.key)}
              title="${t.label}"
              aria-label="${t.label}"
            >
              <litgui-icon icon="${t.icon}"></litgui-icon>
              <span class="nav-item-label">${t.label}</span>
            </button>
          `)}

          <div class="nav-divider"></div>

          <button
            class="nav-item"
            @click=${()=>this._navigate("settings")}
            title="Settings"
            aria-label="Panel Settings"
          >
            <litgui-icon icon="mdi:cog"></litgui-icon>
            <span class="nav-item-label">Settings</span>
          </button>
        </div>

        ${this.standalone?"":B`
          <div class="nav-footer">
            <button class="pin-btn" @click=${this._togglePin} title="${t?"Pin sidebar":"Collapse sidebar"}">
              <litgui-icon icon="${t?"mdi:pin":"mdi:pin-off"}"></litgui-icon>
              <span>${t?"Pin":"Collapse"}</span>
            </button>
            <a class="brand-link" href="https://litgui.com" target="_blank" rel="noopener noreferrer" aria-label="LitGUI — litgui.com">
              ${ms('<svg xmlns="http://www.w3.org/2000/svg" viewBox="-2 -2 124 48" width="400" height="155">\n  <path d="M12 18 L5 28 L12 38" stroke="#1A1A1A" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" fill="none"/>\n  <path d="M28 38 L35 28 L28 18" stroke="#1A1A1A" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" fill="none"/>\n  <path d="M20 30 C20 30 15 20 15 16 C15 12 17 10 20 10 C23 10 25 12 25 16 C25 20 20 30 20 30Z" fill="#EF9F27" opacity="0.9"/>\n  <path d="M20 26 C20 26 17 20 17 18 C17 15 18 14 20 14 C22 14 23 15 23 18 C23 20 20 26 20 26Z" fill="#F5C475"/>\n  \x3c!-- LitGUI wordmark — DM Sans outlined --\x3e\n  <path fill="#1A1A1A" transform="translate(42.000 38.000) scale(0.028000 -0.028000)" d="M73 0V700H173V79H493V0Z"/>\n  <path fill="#1A1A1A" transform="translate(57.036 38.000) scale(0.028000 -0.028000)" d="M75 0V504H175V0ZM126 599Q97 599 78.5 617.0Q60 635 60 663Q60 690 78.5 707.5Q97 725 126 725Q154 725 173.0 707.5Q192 690 192 663Q192 635 173.0 617.0Q154 599 126 599Z"/>\n  <path fill="#1A1A1A" transform="translate(64.036 38.000) scale(0.028000 -0.028000)" d="M276 0Q228 0 193.0 15.0Q158 30 139.0 65.0Q120 100 120 160V419H33V504H120L132 630H220V504H363V419H220V159Q220 116 238.0 100.5Q256 85 300 85H358V0Z"/>\n  <path fill="#6B6560" transform="translate(75.376 38.000) scale(0.028000 -0.028000)" d="M376 -12Q278 -12 204.0 33.5Q130 79 89.5 160.5Q49 242 49 350Q49 457 90.5 538.5Q132 620 207.5 666.0Q283 712 386 712Q502 712 580.0 656.0Q658 600 680 500H598Q584 568 528.5 608.0Q473 648 386 648Q306 648 246.5 612.0Q187 576 154.0 509.5Q121 443 121 350Q121 257 153.5 190.0Q186 123 243.5 87.0Q301 51 376 51Q494 51 553.5 121.0Q613 191 621 314H410V371H693V0H629L623 124Q597 81 563.5 50.0Q530 19 484.5 3.5Q439 -12 376 -12Z"/>\n  <path fill="#6B6560" transform="translate(96.516 38.000) scale(0.028000 -0.028000)" d="M324 -12Q253 -12 195.5 16.0Q138 44 104.0 103.5Q70 163 70 255V700H140V254Q140 183 163.5 137.5Q187 92 229.0 71.0Q271 50 325 50Q380 50 421.0 71.0Q462 92 485.0 137.5Q508 183 508 254V700H578V255Q578 163 544.0 103.5Q510 44 452.5 16.0Q395 -12 324 -12Z"/>\n  <path fill="#6B6560" transform="translate(114.660 38.000) scale(0.028000 -0.028000)" d="M78 0V700H148V0Z"/>\n</svg>')}
            </a>
          </div>
        `}
      </nav>
    `}_selectSource(t){this.dispatchEvent(new CustomEvent("volumio-navigate",{detail:{view:"browse",source:t.name,sourceUri:t.uri,pluginName:t.plugin_name},bubbles:!0,composed:!0}))}_navigate(t){this.dispatchEvent(new CustomEvent("volumio-navigate",{detail:{view:t},bubbles:!0,composed:!0}))}_togglePin(){const t="collapsed"===this.mode;this.dispatchEvent(new CustomEvent("volumio-nav-pin",{detail:{pinned:t},bubbles:!0,composed:!0}))}});customElements.define("volumio-quality-badge",class extends rt{static get properties(){return{quality:{type:Object},size:{type:String}}}static get styles(){return a`
      :host {
        display: inline-block;
      }

      .badge {
        display: inline-flex;
        align-items: center;
        padding: 2px 8px;
        border-radius: 10px;
        font-weight: 600;
        text-transform: uppercase;
        letter-spacing: 0.3px;
        line-height: 1;
        white-space: nowrap;
      }

      .badge.normal {
        font-size: 11px;
        height: 22px;
      }

      .badge.small {
        font-size: 10px;
        height: 18px;
        padding: 1px 6px;
      }

      .badge.large {
        font-size: 13px;
        height: 26px;
        padding: 3px 12px;
      }
    `}constructor(){super(),this.quality=null,this.size="normal"}render(){if(!this.quality||"unknown"===this.quality.tier||!this.quality.label)return B``;const t=this.quality,e="small"===this.size?"small":"large"===this.size?"large":"normal";return B`
      <span
        class="badge ${e}"
        style="color: ${t.color}; background: ${t.colorBg};"
        aria-label="Audio quality: ${t.label}"
        title="${t.tierLabel}: ${t.label}"
      >
        ${t.label}
      </span>
    `}});const _s={qobuz:"Qobuz",tidal:"TIDAL",mpd:"Local",webradio:"Radio",spotify:"Spotify",spop:"Spotify",pandora:"Pandora",youtube:"YouTube",youtube2:"YouTube",qobuzconnect:"Qobuz Connect",tidalconnect:"TIDAL Connect",airplay_emulation:"AirPlay",soloist_connect:"Spotify Connect"},bs={mpd:"mdi:folder-music",webradio:"mdi:radio"};customElements.define("volumio-source-badge",class extends rt{static get properties(){return{source:{type:String}}}static get styles(){return a`
      :host {
        display: inline-flex;
        align-items: center;
      }

      .source {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        font-size: 11px;
        color: var(--secondary-text-color, #727272);
        white-space: nowrap;
      }

      litgui-icon {
        --mdc-icon-size: 14px;
        width: 14px;
        height: 14px;
      }
    `}constructor(){super(),this.source=""}render(){if(!this.source)return B``;const t=_s[this.source]||this.source,e=bs[this.source]||null;return B`
      <span class="source">
        ${e?B`<litgui-icon icon="${e}"></litgui-icon>`:""}
        ${t}
      </span>
    `}});const ys=new Set(["ok","unchanged","timeout","stale"]);customElements.define("volumio-seek-bar",class extends rt{static get properties(){return{duration:{type:Number},position:{type:Number},positionUpdatedAt:{type:String,attribute:"position-updated-at"},playerState:{type:String,attribute:"player-state"},stale:{type:Boolean,reflect:!0},noSeek:{type:Boolean,reflect:!0,attribute:"no-seek"},trackKey:{type:String,attribute:"track-key"},collapse:{type:Boolean,reflect:!0},stacked:{type:Boolean,reflect:!0},_pos:{state:!0},_drag:{state:!0},_keys:{state:!0}}}static get styles(){return a`
      :host {
        display: block;
        min-width: 0;
        user-select: none;
        -webkit-user-select: none;
        -webkit-tap-highlight-color: transparent;
      }
      :host([collapse]:not([active])) {
        display: none;
      }

      .row {
        display: flex;
        align-items: center;
        width: 100%;
        gap: 6px;
      }
      .row.inactive {
        visibility: hidden;
      }

      .time {
        font-size: 11px;
        color: var(--secondary-text-color);
        min-width: 36px;
        text-align: center;
        font-variant-numeric: tabular-nums;
      }

      /* The hit area is taller than the rail: a finger needs about 20 px or more. */
      .hit {
        flex: 1;
        min-width: 0;
        height: 20px;
        display: flex;
        align-items: center;
        cursor: pointer;
        touch-action: pan-y; /* a vertical swipe scrolls (pointercancel: nothing sent) */
        outline: none;
        position: relative;
      }
      :host([stale]) .hit,
      :host([no-seek]) .hit {
        cursor: default;
      }
      :host([no-seek]) .thumb {
        display: none;
      }

      .rail {
        position: relative;
        width: 100%;
        height: 4px;
        border-radius: 2px;
        background: var(--divider-color, rgba(255, 255, 255, 0.15));
        transition: height 0.1s;
      }
      .hit:hover .rail,
      .hit.dragging .rail {
        height: 6px;
      }

      .fill {
        height: 100%;
        background: var(--primary-color, #03a9f4);
        border-radius: 2px;
        position: relative;
      }

      .thumb {
        position: absolute;
        right: -6px;
        top: 50%;
        transform: translateY(-50%);
        width: 12px;
        height: 12px;
        border-radius: 50%;
        background: var(--primary-color, #03a9f4);
        opacity: 0;
        transition: opacity 0.1s, transform 0.1s;
      }
      .hit:hover .thumb,
      .hit:focus-visible .thumb,
      .hit.dragging .thumb {
        opacity: 1;
      }
      .hit.dragging .thumb {
        transform: translateY(-50%) scale(1.3);
      }
      .hit:focus-visible .rail {
        outline: 2px solid var(--primary-color, #03a9f4);
        outline-offset: 3px;
      }
      /* A touch screen has no hover: the thumb is always shown. */
      @media (hover: none) {
        .thumb {
          opacity: 1;
        }
      }

      /* ── Stacked: track on top, times under it (Now Playing) ── */
      :host([stacked]) .row {
        display: grid;
        grid-template-columns: 1fr 1fr;
        grid-template-areas:
          "track track"
          "cur dur";
        row-gap: 0;
        column-gap: 8px;
      }
      :host([stacked]) .hit {
        grid-area: track;
        height: var(--volumio-seek-hit, 44px);
        padding: 0 10px;
        box-sizing: border-box;
      }
      :host([stacked]) .rail {
        height: 6px;
        border-radius: 3px;
      }
      :host([stacked]) .hit:hover .rail,
      :host([stacked]) .hit.dragging .rail {
        height: 8px;
      }
      :host([stacked]) .fill {
        border-radius: 3px;
      }
      :host([stacked]) .thumb {
        right: -9px;
        width: 18px;
        height: 18px;
      }
      :host([stacked]) .time {
        font-size: 13px;
        min-width: 0;
        padding: 0 10px;
      }
      :host([stacked]) .time.cur {
        grid-area: cur;
        text-align: left;
      }
      :host([stacked]) .time.dur {
        grid-area: dur;
        text-align: right;
      }
    `}constructor(){super(),this.duration=0,this.position=0,this.positionUpdatedAt="",this.playerState="idle",this.stale=!1,this.noSeek=!1,this.trackKey="",this.collapse=!1,this.stacked=!1,this._pos=0,this._drag=null,this._keys=new Map,this._held=null,this._holdTimer=null,this._rafId=null}connectedCallback(){super.connectedCallback();const t=()=>{if(!this._drag&&null===this._keyPos&&this._playingNow()){const t=this._compute();t!==this._pos&&(this._pos=t)}this._rafId=requestAnimationFrame(t)};this._rafId=requestAnimationFrame(t)}disconnectedCallback(){super.disconnectedCallback(),this._rafId&&cancelAnimationFrame(this._rafId),this._rafId=null,this._clearHold()}get _active(){return("playing"===this.playerState||"paused"===this.playerState)&&Number.isFinite(this.duration)&&this.duration>0}_playingNow(){return"playing"===this.playerState&&this._active&&!this.stale}_maxSeek(){return Math.floor(this.duration||0)}get _keyPos(){let t=null;for(const e of this._keys.values())null!==e.pos&&(t=e.pos);return t}_compute(){const t=this.duration||0;let e,i=null;if(this._held)e=this._held.pos,i=this._held.at;else if(e=this.position||0,this.positionUpdatedAt){const t=new Date(this.positionUpdatedAt).getTime();Number.isFinite(t)&&(i=t)}const s=this._playingNow()&&null!==i?e+(Date.now()-i)/1e3:e;return t>0?Math.max(0,Math.min(s,t)):Math.max(0,s)}willUpdate(t){(this._drag||null!==this._keyPos)&&(t.has("stale")&&this.stale||t.has("trackKey")&&void 0!==t.get("trackKey")||t.has("duration")&&void 0!==t.get("duration")&&t.get("duration")!==this.duration||t.has("playerState")&&!this._active)&&this._cancel(),t.has("trackKey")&&void 0!==t.get("trackKey")&&this._clearHold(),this._held&&(t.has("position")||t.has("positionUpdatedAt")||t.has("duration")||t.has("stale")||t.has("playerState"))&&this._clearHold(),this._drag||null!==this._keyPos||(this._pos=this._compute()),this.toggleAttribute("active",this._active)}_posFromX(t){const e=this.renderRoot.querySelector(".rail").getBoundingClientRect();return(e.width>0?Math.max(0,Math.min(1,(t-e.left)/e.width)):0)*this.duration}_onPointerDown(t){!this._active||this.stale||this.noSeek||this._drag||null!==this._keyPos||!t.isPrimary||"mouse"===t.pointerType&&0!==t.button||(t.preventDefault(),this.renderRoot.querySelector(".hit").focus({preventScroll:!0}),t.currentTarget.setPointerCapture(t.pointerId),this._clearHold(),this._drag={id:t.pointerId,pos:this._posFromX(t.clientX)})}_onPointerMove(t){this._drag&&t.pointerId===this._drag.id&&(this._drag={id:t.pointerId,pos:this._posFromX(t.clientX)})}_onPointerUp(t){if(!this._drag||t.pointerId!==this._drag.id)return;const e=this._posFromX(t.clientX);this._drag=null,this._send(e)}_onPointerCancel(t){this._drag&&t.pointerId===this._drag.id&&this._cancel()}_onLostCapture(t){this._drag&&t.pointerId===this._drag.id&&this._cancel()}_onKeyDown(t){if("Escape"===t.key&&(this._drag||null!==this._keyPos))return t.preventDefault(),t.stopPropagation(),void this._cancel();const e="ArrowRight"===t.key||"ArrowUp"===t.key?5:"ArrowLeft"===t.key||"ArrowDown"===t.key?-5:0;if(!e||this.noSeek)return;const i=t.repeat?this._keys.get(t.key):void 0;if(!i&&(t.altKey||t.ctrlKey||t.metaKey||t.shiftKey))return;if(t.preventDefault(),t.stopPropagation(),t.repeat&&(!i||null===i.pos))return;let s=null;if(this._active&&!this.stale&&!this._drag){const t=this._keyPos;null===t&&this._clearHold();const o=i?i.pos:t??Math.floor(this._pos);s=Math.max(0,Math.min(this._maxSeek(),o+e))}const o=new Map(this._keys);o.delete(t.key),o.set(t.key,{pos:s}),this._keys=o}_onKeyUp(t){const e=this._keys.get(t.key);if(!e)return;const i=new Map(this._keys);i.delete(t.key),this._keys=i,null!==e.pos&&this._send(e.pos)}_onBlur(){this._keys.size&&(this._keys=new Map,this._pos=this._compute())}_send(t){const e=Math.max(0,Math.min(this._maxSeek(),Math.floor(t))),i={pos:e,at:Date.now()};this._held=i,this._pos=this._compute(),clearTimeout(this._holdTimer),this._holdTimer=setTimeout(()=>{this._holdTimer=null,this._held=null,this._pos=this._compute()},13e3),this.dispatchEvent(new CustomEvent("volumio-command",{detail:{command:"seek",value:e,onOutcome:t=>this._onSeekOutcome(i,t)},bubbles:!0,composed:!0}))}_onSeekOutcome(t,e){this._held!==t||void 0===e||ys.has(e)||(this._clearHold(),this._drag||null!==this._keyPos||(this._pos=this._compute()))}_cancel(){this._drag=null,null!==this._keyPos&&(this._keys=new Map([...this._keys.keys()].map(t=>[t,{pos:null}]))),this._pos=this._compute()}_clearHold(){this._held=null,clearTimeout(this._holdTimer),this._holdTimer=null}render(){const t=this._active;if(!t&&this.collapse)return j;const e=this.duration||0,i=this._keyPos,s=this._drag?this._drag.pos:null!==i?i:this._pos,o=Math.max(0,Math.min(e,s)),a=e>0?Math.min(100,o/e*100):0,r=`${yt(o)} of ${yt(e)}`;return B`
      <div class="row ${t?"":"inactive"}">
        <span class="time cur">${yt(o)}</span>
        <div
          class="hit ${this._drag?"dragging":""}"
          role="slider"
          tabindex="${!t||this.stale||this.noSeek?"-1":"0"}"
          aria-label="Seek"
          aria-orientation="horizontal"
          aria-valuemin="0"
          aria-valuemax="${this._maxSeek()}"
          aria-valuenow="${Math.floor(o)}"
          aria-valuetext="${r}"
          aria-disabled="${this.stale||this.noSeek||!t?"true":"false"}"
          @pointerdown=${this._onPointerDown}
          @pointermove=${this._onPointerMove}
          @pointerup=${this._onPointerUp}
          @pointercancel=${this._onPointerCancel}
          @lostpointercapture=${this._onLostCapture}
          @contextmenu=${t=>t.preventDefault()}
          @keydown=${this._onKeyDown}
          @keyup=${this._onKeyUp}
          @blur=${this._onBlur}
        >
          <div class="rail">
            <div class="fill" style="width: ${a}%"><div class="thumb"></div></div>
          </div>
        </div>
        <span class="time dur">${yt(e)}</span>
      </div>
    `}});const fs=(t,e)=>"playing"===t||!!e;customElements.define("volumio-player-bar",class extends rt{static get properties(){return{playerState:{type:String,attribute:"player-state"},starting:{type:Boolean},title:{type:String},artist:{type:String},albumArt:{type:String,attribute:"album-art"},duration:{type:Number},position:{type:Number},positionUpdatedAt:{type:String,attribute:"position-updated-at"},volume:{type:Number},muted:{type:Boolean},shuffle:{type:Boolean},repeat:{type:String},quality:{type:Object},source:{type:String},volumeEnabled:{type:Boolean,attribute:"volume-enabled"},isFavorite:{type:Boolean,attribute:"is-favorite"},mini:{type:Boolean},devices:{type:Boolean},devicesOpen:{type:Boolean,attribute:"devices-open"},stale:{type:Boolean,reflect:!0},noSeek:{type:Boolean,attribute:"no-seek"},tapFailures:{type:Number},trackKey:{type:String,attribute:"track-key"},_displayPosition:{type:Number,state:!0},_miniVolOpen:{type:Boolean,state:!0},_miniMenuOpen:{type:Boolean,state:!0}}}static get styles(){return a`
      :host {
        display: block;
        position: relative;
        z-index: 100;
      }

      /* T70-L: edge-to-edge phones (viewport-fit=cover), e.g. landscape: the controls stay clear of
         the gesture area (bottom inset, added below the 80 px) and of a side camera cutout. */
      .player-bar {
        display: flex;
        align-items: center;
        height: var(--volumio-player-bar-height, 80px);
        padding: 0 max(var(--volumio-space-md, 16px), env(safe-area-inset-right, 0px))
          env(safe-area-inset-bottom, 0px) max(var(--volumio-space-md, 16px), env(safe-area-inset-left, 0px));
        background: var(--card-background-color, #1e1e1e);
        border-top: 1px solid var(--divider-color, rgba(255,255,255,0.12));
        gap: var(--volumio-space-md, 16px);
      }

      /* ── Album art ─────────────────────────────── */
      .art {
        width: 56px;
        height: 56px;
        border-radius: 4px;
        object-fit: cover;
        cursor: pointer;
        flex-shrink: 0;
        background: var(--divider-color, #333);
      }

      .art-placeholder {
        width: 56px;
        height: 56px;
        border-radius: 4px;
        flex-shrink: 0;
        background: var(--divider-color, #333);
        display: flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
      }

      .art-placeholder litgui-icon {
        --mdc-icon-size: 28px;
        color: var(--secondary-text-color);
      }

      /* ── Track info ────────────────────────────── */
      .track-info {
        flex: 0 1 200px;
        min-width: 0;
        cursor: pointer;
      }

      .track-title {
        font-size: 14px;
        font-weight: 600;
        color: var(--primary-text-color);
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        line-height: 1.3;
      }

      .track-artist {
        font-size: 12px;
        color: var(--secondary-text-color);
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        line-height: 1.3;
      }

      .track-info-wrap {
        display: flex;
        align-items: center;
        gap: 8px;
        flex: 0 1 220px;
        min-width: 0;
      }

      .fav-btn {
        background: none;
        border: none;
        padding: 4px;
        cursor: pointer;
        color: var(--secondary-text-color);
        display: flex;
        align-items: center;
        justify-content: center;
        flex: 0 0 auto;
      }

      .fav-btn litgui-icon {
        --mdc-icon-size: 20px;
      }

      .fav-btn.active {
        color: #e91e63;
      }

      /* ── Progress section ──────────────────────── */
      .progress-section {
        flex: 1;
        display: flex;
        flex-direction: column;
        align-items: center;
        min-width: 200px;
        gap: 2px;
      }

      .controls-row {
        display: flex;
        align-items: center;
        gap: var(--volumio-space-sm, 8px);
      }

      .ctrl-btn {
        width: 36px;
        height: 36px;
        border-radius: 50%;
        border: none;
        background: transparent;
        color: var(--primary-text-color);
        cursor: pointer;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 0;
        transition: background 0.15s;
      }

      .ctrl-btn:hover {
        background: var(--divider-color, rgba(255,255,255,0.08));
      }

      .ctrl-btn.play-pause {
        width: 42px;
        height: 42px;
      }

      .ctrl-btn.play-pause litgui-icon {
        --mdc-icon-size: 28px;
      }

      .ctrl-btn.active {
        color: var(--primary-color, #03a9f4);
      }

      .ctrl-btn litgui-icon {
        --mdc-icon-size: 22px;
      }

      .ctrl-btn:disabled {
        opacity: 0.3;
        cursor: not-allowed;
      }

      .progress-row {
        width: 100%;
      }

      /* ── Right section (quality, volume) ────────── */
      .right-section {
        display: flex;
        align-items: center;
        gap: var(--volumio-space-sm, 8px);
        flex-shrink: 0;
      }

      .quality-source {
        display: flex;
        flex-direction: column;
        align-items: flex-end;
        gap: 2px;
      }

      .volume-section {
        display: flex;
        align-items: center;
        gap: 4px;
      }

      .vol-btn {
        width: 32px;
        height: 32px;
        border-radius: 50%;
        border: none;
        background: transparent;
        color: var(--primary-text-color);
        cursor: pointer;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 0;
      }

      .vol-btn:hover {
        background: var(--divider-color, rgba(255,255,255,0.08));
      }

      .vol-btn.active {
        color: var(--primary-color, #03a9f4);
      }

      .vol-btn litgui-icon {
        --mdc-icon-size: 20px;
      }

      .vol-slider {
        width: 100px;
        height: 4px;
        -webkit-appearance: none;
        appearance: none;
        background: var(--divider-color, rgba(255,255,255,0.15));
        border-radius: 2px;
        outline: none;
        cursor: pointer;
      }

      .vol-slider::-webkit-slider-thumb {
        -webkit-appearance: none;
        width: 14px;
        height: 14px;
        border-radius: 50%;
        background: var(--primary-color, #03a9f4);
        cursor: pointer;
      }

      .vol-slider::-moz-range-thumb {
        width: 14px;
        height: 14px;
        border-radius: 50%;
        background: var(--primary-color, #03a9f4);
        cursor: pointer;
        border: none;
      }

      /* ── Empty state ────────────────────────────── */
      .empty-state {
        display: flex;
        align-items: center;
        justify-content: center;
        height: var(--volumio-player-bar-height, 80px);
        padding-bottom: env(safe-area-inset-bottom, 0px);
        background: var(--card-background-color, #1e1e1e);
        border-top: 1px solid var(--divider-color, rgba(255,255,255,0.12));
        color: var(--secondary-text-color);
        font-size: 14px;
        gap: 8px;
      }

      .empty-state .vol-btn {
        position: absolute;
        right: max(var(--volumio-space-md, 16px), env(safe-area-inset-right, 0px));
      }

      .empty-state litgui-icon {
        --mdc-icon-size: 20px;
      }

      /* ── Responsive ─────────────────────────────── */
      @media (max-width: 1024px) {
        .quality-source {
          display: none;
        }
      }

      @media (max-width: 768px) {
        .player-bar {
          flex-wrap: wrap;
          height: auto;
          min-height: var(--volumio-player-bar-height, 80px);
          padding: var(--volumio-space-sm, 8px) max(var(--volumio-space-md, 16px), env(safe-area-inset-right, 0px))
            calc(var(--volumio-space-sm, 8px) + env(safe-area-inset-bottom, 0px))
            max(var(--volumio-space-md, 16px), env(safe-area-inset-left, 0px));
          gap: var(--volumio-space-sm, 8px);
        }

        .progress-section {
          order: 10;
          width: 100%;
          flex: 1 1 100%;
          min-width: 0;
        }

        .volume-section {
          display: none;
        }
      }

      /* ── Skeleton / loading state ──────────────── */
      @keyframes shimmer {
        0% { opacity: 0.3; }
        50% { opacity: 0.15; }
        100% { opacity: 0.3; }
      }

      .skeleton-bar-row {
        display: flex;
        align-items: center;
        gap: var(--volumio-space-md, 16px);
        height: var(--volumio-player-bar-height, 80px);
        padding: var(--volumio-space-sm, 8px) max(var(--volumio-space-md, 16px), env(safe-area-inset-right, 0px))
          calc(var(--volumio-space-sm, 8px) + env(safe-area-inset-bottom, 0px))
          max(var(--volumio-space-md, 16px), env(safe-area-inset-left, 0px));
        background: var(--card-background-color, #1e1e1e);
        border-top: 1px solid var(--divider-color, rgba(255,255,255,0.12));
      }

      .skeleton-art {
        width: 56px;
        height: 56px;
        border-radius: 4px;
        background: var(--secondary-text-color, #888);
        animation: shimmer 1.4s ease-in-out infinite;
        flex: 0 0 auto;
      }

      .skeleton-info {
        display: flex;
        flex-direction: column;
        gap: 6px;
        flex: 0 1 220px;
      }

      .skeleton-bar {
        height: 12px;
        border-radius: 4px;
        background: var(--secondary-text-color, #888);
        animation: shimmer 1.4s ease-in-out infinite;
      }

      .skeleton-bar.title { width: 70%; height: 14px; }
      .skeleton-bar.artist { width: 50%; }

      .skeleton-progress {
        flex: 1;
        height: 4px;
        border-radius: 2px;
        background: var(--secondary-text-color, #888);
        animation: shimmer 1.4s ease-in-out infinite;
      }

      /* ── Mini mode (T48 Phase 2a) ──────────── */
      .mini-bar {
        box-sizing: border-box;
        position: relative;
        display: flex;
        align-items: center;
        gap: 12px;
        height: calc(var(--volumio-mobile-mini-height, 64px) + env(safe-area-inset-bottom, 0px));
        padding: 0 max(12px, env(safe-area-inset-right, 0px)) env(safe-area-inset-bottom, 0px)
          max(12px, env(safe-area-inset-left, 0px));
        background: var(--card-background-color, #1a1a1a);
      }
      .mini-progress {
        position: absolute;
        top: 0;
        left: 0;
        right: 0;
        height: 2px;
        background: var(--divider-color, rgba(255, 255, 255, 0.12));
      }
      .mini-progress-fill {
        height: 100%;
        background: var(--primary-color, #03a9f4);
      }
      .mini-art {
        width: 40px;
        height: 40px;
        border-radius: 6px;
        object-fit: cover;
        flex: 0 0 auto;
        background: var(--divider-color, #333);
      }
      .mini-art-ph {
        display: flex;
        align-items: center;
        justify-content: center;
      }
      .mini-art-ph litgui-icon {
        --mdc-icon-size: 22px;
        color: var(--secondary-text-color);
      }
      .mini-main {
        flex: 1;
        min-width: 0;
        display: flex;
        align-items: center;
        gap: 12px;
        cursor: pointer;
      }
      .mini-main.idle {
        cursor: default;
      }
      .mini-info {
        flex: 1;
        min-width: 0;
      }
      .mini-title {
        font-size: 13.5px;
        font-weight: 500;
        color: var(--primary-text-color);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        line-height: 1.3;
      }
      .mini-artist {
        font-size: 12px;
        color: var(--secondary-text-color);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        line-height: 1.3;
      }
      .mini-play {
        width: 44px;
        height: 44px;
        flex: 0 0 auto;
        border: none;
        background: transparent;
        color: var(--primary-text-color);
        display: flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        padding: 0;
      }
      .mini-play litgui-icon {
        --mdc-icon-size: 30px;
      }

      /* ── Mini controls (T48 Phase 2c) ──────── */
      .mini-controls {
        position: relative;
        display: flex;
        align-items: center;
        gap: 2px;
        flex: 0 0 auto;
      }
      .mini-controls .ctrl {
        width: 40px;
        height: 40px;
        flex: 0 0 auto;
        border: none;
        background: transparent;
        color: var(--primary-text-color);
        display: flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        padding: 0;
        border-radius: 6px;
      }
      .mini-controls .ctrl:hover {
        background: var(--divider-color, rgba(255, 255, 255, 0.08));
      }
      .mini-controls .ctrl.active {
        color: var(--primary-color, #03a9f4);
      }
      .mini-controls .ctrl litgui-icon {
        --mdc-icon-size: 24px;
      }

      .mini-vol-pop {
        position: absolute;
        bottom: calc(100% + 8px);
        right: 48px;
        background: var(--card-background-color, #1a1a1a);
        border: 1px solid var(--divider-color, rgba(255, 255, 255, 0.12));
        border-radius: 10px;
        padding: 12px 8px;
        display: flex;
        justify-content: center;
        box-shadow: 0 4px 16px rgba(0, 0, 0, 0.4);
        z-index: 20;
      }
      .mini-vol-slider {
        writing-mode: vertical-lr;
        direction: rtl;
        width: 24px;
        height: 120px;
      }

      .mini-menu {
        position: absolute;
        bottom: calc(100% + 8px);
        right: 0;
        min-width: 180px;
        background: var(--card-background-color, #1a1a1a);
        border: 1px solid var(--divider-color, rgba(255, 255, 255, 0.12));
        border-radius: 10px;
        padding: 4px;
        box-shadow: 0 4px 16px rgba(0, 0, 0, 0.4);
        z-index: 20;
      }
      .mini-menu-row {
        display: flex;
        align-items: center;
        gap: 12px;
        min-height: 44px;
        padding: 0 12px;
        border: none;
        background: transparent;
        color: var(--primary-text-color);
        width: 100%;
        cursor: pointer;
        border-radius: 6px;
        font-size: 14px;
      }
      .mini-menu-row:hover {
        background: var(--divider-color, rgba(255, 255, 255, 0.08));
      }
      .mini-menu-row.active {
        color: var(--primary-color, #03a9f4);
      }
      .mini-menu-row litgui-icon {
        --mdc-icon-size: 22px;
        flex: 0 0 auto;
      }
      .mini-menu-row .row-label-trailing {
        margin-left: auto;
        color: var(--secondary-text-color);
        font-size: 12px;
      }

      /* T70-W: stale state (page slept / socket dropped) until fresh state arrives */
      :host([stale]) .art,
      :host([stale]) .art-placeholder,
      :host([stale]) .track-title,
      :host([stale]) .progress-row volumio-seek-bar,
      :host([stale]) .mini-art,
      :host([stale]) .mini-title,
      :host([stale]) .mini-progress {
        opacity: 0.45;
        filter: grayscale(1);
        /* delayed: a resume check that answers at once does not flash */
        transition: opacity 0.2s 0.3s, filter 0.2s 0.3s;
      }
      .stale-hint {
        font-style: italic;
        animation: stale-hint-in 0.2s 0.3s both;
      }
      @keyframes stale-hint-in {
        from { opacity: 0; }
        to { opacity: 1; }
      }
    `}constructor(){super(),this.playerState="idle",this.starting=!1,this.title="",this.artist="",this.albumArt="",this.duration=0,this.position=0,this.positionUpdatedAt="",this.volume=0,this.muted=!1,this.shuffle=!1,this.repeat="off",this.quality=null,this.source="",this.volumeEnabled=!0,this.isFavorite=!1,this.mini=!1,this.stale=!1,this.noSeek=!1,this.tapFailures=0,this.trackKey="",this._displayPosition=0,this._rafId=null,this._miniVolOpen=!1,this._miniMenuOpen=!1,this._volDragging=!1,this._volResyncPending=!1}connectedCallback(){super.connectedCallback(),this._startProgressAnimation()}disconnectedCallback(){super.disconnectedCallback(),this._stopProgressAnimation()}updated(t){(t.has("position")||t.has("positionUpdatedAt")||t.has("playerState"))&&(this._displayPosition=this.position||0),t.has("stale")&&!0===t.get("stale")&&!this.stale&&this._resyncVolume(),t.has("tapFailures")&&void 0!==t.get("tapFailures")&&this._resyncVolume(),t.has("volume")&&void 0!==t.get("volume")&&this._resyncVolume()}_resyncVolume(){if(this._volDragging)this._volResyncPending=!0;else{this._volResyncPending=!1;for(const t of this.renderRoot?.querySelectorAll?.(".vol-slider, .mini-vol-slider")||[])t.value=String(this.volume)}}_startProgressAnimation(){const t=()=>{if(this.mini&&"playing"===this.playerState&&this.positionUpdatedAt&&!this.stale){const t=new Date(this.positionUpdatedAt).getTime(),e=(Date.now()-t)/1e3,i=(this.position||0)+e;this._displayPosition=Math.min(i,this.duration||1/0)}this._rafId=requestAnimationFrame(t)};this._rafId=requestAnimationFrame(t)}_stopProgressAnimation(){this._rafId&&(cancelAnimationFrame(this._rafId),this._rafId=null)}render(){if(this.mini)return this._renderMini();if("unavailable"===this.playerState)return B`
        <div class="skeleton-bar-row" aria-busy="true" aria-label="Loading">
          <div class="skeleton-art"></div>
          <div class="skeleton-info">
            <div class="skeleton-bar title"></div>
            <div class="skeleton-bar artist"></div>
          </div>
          <div class="skeleton-progress"></div>
        </div>
      `;if(!("playing"===this.playerState||"paused"===this.playerState)&&!this.title)return B`
        <div class="empty-state">
          <litgui-icon icon="mdi:music-note-off"></litgui-icon>
          <span>Nothing playing</span>
          ${this._renderDevicesButton("vol-btn")}
        </div>
      `;const t=fs(this.playerState,this.starting),e="one"===this.repeat?"mdi:repeat-once":"mdi:repeat",i="off"!==this.repeat,s=this.muted?"mdi:volume-mute":"mdi:volume-high";return B`
      <div class="player-bar">
        ${this.albumArt?B`<img
              class="art"
              src="${this.albumArt}"
              alt="Album art"
              @click=${this._goToNowPlaying}
              @error=${this._onArtError}
            />`:B`<div class="art-placeholder" @click=${this._goToNowPlaying}>
              <litgui-icon icon="mdi:music-note"></litgui-icon>
            </div>`}

        <div class="track-info-wrap">
          <div class="track-info" @click=${this._goToNowPlaying}>
            <div class="track-title">${this.title||"—"}</div>
            <div class="track-artist">${this.stale?B`<span class="stale-hint" role="status">Updating…</span>`:this.artist||""}</div>
          </div>
          <button
            class="fav-btn ${this.isFavorite?"active":""}"
            @click=${this._toggleFavorite}
            aria-label="${this.isFavorite?"Remove from favorites":"Add to favorites"}"
            title="${this.isFavorite?"Remove from favorites":"Add to favorites"}"
          >
            <litgui-icon icon="${this.isFavorite?"mdi:heart":"mdi:heart-outline"}"></litgui-icon>
          </button>
        </div>

        <div class="progress-section">
          <div class="controls-row">
            <button
              class="ctrl-btn ${this.shuffle?"active":""}"
              @click=${()=>this._command("shuffle_set",!this.shuffle)}
              title="Shuffle ${this.shuffle?"on":"off"}"
              aria-label="Shuffle: ${this.shuffle?"on":"off"}"
            >
              <litgui-icon icon="mdi:shuffle-variant"></litgui-icon>
            </button>

            <button class="ctrl-btn" @click=${()=>this._command("prev")} aria-label="Previous track">
              <litgui-icon icon="mdi:skip-previous"></litgui-icon>
            </button>

            <button class="ctrl-btn play-pause" @click=${()=>this._command("play_pause")} aria-label="${t?"Pause":"Play"}">
              <litgui-icon icon="${t?"mdi:pause":"mdi:play"}"></litgui-icon>
            </button>

            <button class="ctrl-btn" @click=${()=>this._command("next")} aria-label="Next track">
              <litgui-icon icon="mdi:skip-next"></litgui-icon>
            </button>

            <button
              class="ctrl-btn ${i?"active":""}"
              @click=${()=>this._cycleRepeat()}
              title="Repeat: ${this.repeat}"
              aria-label="Repeat: ${this.repeat}"
            >
              <litgui-icon icon="${e}"></litgui-icon>
            </button>
          </div>

          <div class="progress-row">
            <volumio-seek-bar
              player-state="${this.playerState}"
              ?stale=${this.stale}
              ?no-seek=${this.noSeek}
              .duration=${this.duration}
              .position=${this.position}
              position-updated-at="${this.positionUpdatedAt}"
              track-key="${this.trackKey}"
            ></volumio-seek-bar>
          </div>
        </div>

        <div class="right-section">
          <div class="quality-source">
            <volumio-quality-badge .quality=${this.quality}></volumio-quality-badge>
            <volumio-source-badge .source=${this.source}></volumio-source-badge>
          </div>

          ${this.volumeEnabled?B`
            <div class="volume-section">
              <button
                class="vol-btn"
                @click=${()=>this._command("mute_toggle")}
                aria-label="Volume: ${this.muted?"muted":this.volume+"%"}"
              >
                <litgui-icon icon="${s}"></litgui-icon>
              </button>
              <input
                class="vol-slider"
                type="range"
                min="0"
                max="100"
                .value=${String(this.volume)}
                @input=${this._onVolumeInput}
                @change=${this._onVolumeChange}
                @pointerup=${this._onVolumePointerUp} @pointercancel=${this._onVolumePointerUp} @blur=${this._onVolumeDragEnd}
                aria-label="Volume: ${this.volume}%"
              />
            </div>
          `:""}
          ${this._renderDevicesButton("vol-btn")}
        </div>
      </div>
    `}_renderMini(){if(!("playing"===this.playerState||"paused"===this.playerState||"idle"===this.playerState&&this.title))return this.devices?B`
      <div class="mini-bar">
        <div class="mini-main idle"><div class="mini-info"><div class="mini-artist">Nothing playing</div></div></div>
        <div class="mini-controls">${this._renderDevicesButton("ctrl")}</div>
      </div>
    `:B``;const t=fs(this.playerState,this.starting),e=this.duration>0?Math.min(100,this._displayPosition/this.duration*100):0,i="one"===this.repeat?"One":"all"===this.repeat?"All":"Off";return B`
      <div class="mini-bar" @click=${()=>{this._miniVolOpen=!1,this._miniMenuOpen=!1}}>
        <div class="mini-progress"><div class="mini-progress-fill" style="width:${e}%"></div></div>
        <div class="mini-main" @click=${this._goToNowPlaying}>
          ${this.albumArt?B`<img class="mini-art" src="${this.albumArt}" alt="" />`:B`<div class="mini-art mini-art-ph"><litgui-icon icon="mdi:music-note"></litgui-icon></div>`}
          <div class="mini-info">
            <div class="mini-title">${this.title||"—"}</div>
            <div class="mini-artist">${this.stale?B`<span class="stale-hint" role="status">Updating…</span>`:this.artist||""}</div>
          </div>
        </div>
        <div class="mini-controls">
          <button class="ctrl"
            @click=${t=>{t.stopPropagation(),this._command("prev")}}
            aria-label="Previous track"
          >
            <litgui-icon icon="mdi:skip-previous"></litgui-icon>
          </button>
          <button class="ctrl"
            @click=${t=>{t.stopPropagation(),this._command("play_pause")}}
            aria-label="${t?"Pause":"Play"}"
          >
            <litgui-icon icon="${t?"mdi:pause":"mdi:play"}"></litgui-icon>
          </button>
          <button class="ctrl"
            @click=${t=>{t.stopPropagation(),this._command("next")}}
            aria-label="Next track"
          >
            <litgui-icon icon="mdi:skip-next"></litgui-icon>
          </button>
          ${this.volumeEnabled?B`
            <button class="ctrl ${this._miniVolOpen?"active":""}"
              @click=${t=>{t.stopPropagation(),this._miniVolOpen=!this._miniVolOpen,this._miniMenuOpen=!1}}
              aria-label="Volume"
              aria-expanded=${this._miniVolOpen?"true":"false"}
            >
              <litgui-icon icon="${this.muted?"mdi:volume-mute":"mdi:volume-high"}"></litgui-icon>
            </button>
          `:""}
          <button class="ctrl ${this._miniMenuOpen?"active":""}"
            @click=${t=>{t.stopPropagation(),this._miniMenuOpen=!this._miniMenuOpen,this._miniVolOpen=!1}}
            aria-label="More controls"
            aria-expanded=${this._miniMenuOpen?"true":"false"}
          >
            <litgui-icon icon="mdi:dots-vertical"></litgui-icon>
          </button>
          ${this.volumeEnabled&&this._miniVolOpen?B`
            <div class="mini-vol-pop" @click=${t=>t.stopPropagation()}>
              <input class="mini-vol-slider" type="range" min="0" max="100"
                .value=${String(this.volume)}
                @input=${this._onVolumeInput} @change=${this._onVolumeChange}
                @pointerup=${this._onVolumePointerUp} @pointercancel=${this._onVolumePointerUp} @blur=${this._onVolumeDragEnd}
                aria-label="Volume: ${this.volume}%" />
            </div>
          `:""}
          ${this._miniMenuOpen?B`
            <div class="mini-menu" @click=${t=>t.stopPropagation()} @keydown=${this._keepKey}>
              <button class="mini-menu-row ${this.shuffle?"active":""}"
                @click=${t=>{t.stopPropagation(),this._command("shuffle_set",!this.shuffle)}}
              >
                <litgui-icon icon="mdi:shuffle-variant"></litgui-icon>
                <span>Shuffle</span>
                <span class="row-label-trailing">${this.shuffle?"On":"Off"}</span>
              </button>
              <button class="mini-menu-row ${"off"!==this.repeat?"active":""}"
                @click=${t=>{t.stopPropagation(),this._cycleRepeat()}}
              >
                <litgui-icon icon="${"one"===this.repeat?"mdi:repeat-once":"mdi:repeat"}"></litgui-icon>
                <span>Repeat</span>
                <span class="row-label-trailing">${i}</span>
              </button>
              <button class="mini-menu-row ${this.isFavorite?"active":""}"
                @click=${t=>this._toggleFavorite(t)}
              >
                <litgui-icon icon="${this.isFavorite?"mdi:heart":"mdi:heart-outline"}"></litgui-icon>
                <span>Favorite</span>
              </button>
              ${this.devices?B`
                <button class="mini-menu-row ${this.devicesOpen?"active":""}" @click=${()=>{this._miniMenuOpen=!1,this._openDevices()}}>
                  <litgui-icon icon="mdi:speaker"></litgui-icon>
                  <span>Zones</span>
                </button>
              `:""}
            </div>
          `:""}
        </div>
      </div>
    `}_renderDevicesButton(t){return this.devices?B`
      <button class="${t} ${this.devicesOpen?"active":""}" title="Zones" aria-label="Zones" aria-expanded=${this.devicesOpen?"true":"false"}
        @click=${t=>{t.stopPropagation(),this._miniVolOpen=!1,this._miniMenuOpen=!1,this._openDevices()}}>
        <litgui-icon icon="mdi:speaker"></litgui-icon>
      </button>
    `:""}_openDevices(){this.dispatchEvent(new CustomEvent("volumio-navigate",{detail:{view:"devices"},bubbles:!0,composed:!0}))}_command(t,e){this.dispatchEvent(new CustomEvent("volumio-command",{detail:{command:t,value:e},bubbles:!0,composed:!0}))}_cycleRepeat(){const t="off"===this.repeat?"all":"all"===this.repeat?"one":"off";this._command("repeat_set",t)}_onVolumeInput(t){this._volDragging=!0}_onVolumeChange(t){this._volDragging=!1,this._volResyncPending=!1;const e=parseInt(t.target.value,10);this._command("volume_set",e)}_onVolumePointerUp(){setTimeout(()=>this._onVolumeDragEnd(),0)}_onVolumeDragEnd(){this._volDragging&&(this._volDragging=!1,this._volResyncPending&&this._resyncVolume())}_keepKey(t){"Escape"!==t.key&&t.stopPropagation()}_goToNowPlaying(){this.dispatchEvent(new CustomEvent("volumio-navigate",{detail:{view:"now-playing"},bubbles:!0,composed:!0}))}_toggleFavorite(t){t.stopPropagation(),this.dispatchEvent(new CustomEvent("volumio-toggle-favorite",{bubbles:!0,composed:!0}))}_onArtError(t){t.target.style.display="none";const e=document.createElement("div");e.className="art-placeholder",e.innerHTML='<litgui-icon icon="mdi:music-note"></litgui-icon>',t.target.parentNode.insertBefore(e,t.target)}});const ws=40,xs=1e3,ks=t=>"Speaker group"===t.kind,$s="Groups can be used only at home: one of their speakers could be too loud.",Ss="Turning on…",As=t=>`${t} song${1===t?"":"s"}`;class Cs{constructor({request:t,service:e,onChange:i,away:s=!1,now:o=()=>performance.now()}){this.away=s,this._request=t,this._service=e,this._onChange=i,this._now=o,this.shown=!1,this.known=!1,this.reachable=!0,this.zones=[],this.speakers={signedIn:null,items:[]},this.fromAway=!1,this.awayOpen=!1,this.job=null,this.question=null,this._running=new Map,this._notes=new Map,this._sent=0,this._applied=0,this._misses=0,this._asked=-1/0,this._due=!1,this._later=null,this._seen=new Map}get offered(){return this.known&&(this.zones.length>1||this.outputs.length>0||this.away&&!this.fromAway)}get outputs(){const{signedIn:t,items:e}=this.speakers;return!1===t?e.filter(t=>t.on):e}get self(){return this.zones.find(t=>t.isSelf)||null}get moving(){return!!this.job&&!this.job.outcome}get waiting(){return this.moving||this._running.size>0}busy(t){return this._running.has(t)||this.moving&&"watching"!==this.job.step&&(this.job.to===t||this.job.from===t)}turning(t){return!!this._running.get(t)?.text}turningOn(t){return this._running.get(t)?.text===Ss||!this.turning(t)&&!!this.speakers.items.find(e=>e.id===t)?.starting}name(t){return this.zones.find(e=>e.id===t)?.name||"That player"}note(t){if(this.turning(t))return this._running.get(t).text;const e=this._notes.get(t);if(e&&e.until>this._now())return e.text;const i=this.speakers.items.find(e=>e.id===t);if(i?.failed)return this._turnReason(i,!0,{reason:i.failed});if(i?.starting)return Ss;if(i?.cant&&!i.on)return this._turnReason(i,!0,{reason:"cant_play"});const s=i?.waits?"On. Starts with the music.":"",o=i?.was?`It was at ${i.was} and has been turned down.`:"",a=!this.away&&i?.byAway>=0?`Switched on from away at ${new Date(Date.now()-1e3*i.byAway).toLocaleTimeString([],{hour:"numeric",minute:"2-digit"})}.`:"";return s||o||a?[s,a,o].filter(Boolean).join(" "):this.job&&this.job.to===t?this._jobText(this.job):""}count(t){const{job:e}=this;return this.moving&&e.to===t&&"sending"===e.step?`${e.done} of ${e.total}`:""}_jobText(t){const e=this.name(t.to),i=this.name(t.from);if(!t.outcome)return"putBack"===t.kind?"Putting its songs back…":{checking:"Checking…",sending:"Sending the songs…",starting:`${e} is starting…`,pausing:`Pausing ${i}…`,watching:"The music plays here now.",undoing:`That didn't work. ${e} gets its own songs back…`}[t.step]||"";if("ok"===t.outcome)return"putBack"===t.kind?t.leftOut?`Its songs are back, but ${As(t.leftOut)} couldn't be found. Put back stays in the menu.`:"Its songs are back.":["play"===this.zones.find(e=>e.id===t.to)?.status?"The music plays here now.":"",t.leftOut?`${As(t.leftOut)} can't be played here and ${1===t.leftOut?"was":"were"} left out.`:"",!1===t.synced?"The song started from the beginning.":"",t.both?`${i} couldn't be paused: both are playing.`:""].filter(Boolean).join(" ");const s=this.zones.find(e=>e.id===t.to)?.kept;return[this.reason(t),"putBack"===t.kind?"":void 0===t.restored?t.trial?`Nothing else was changed, but the song may be at the end of ${e}'s queue now.`:"Nothing was changed.":t.silent?`${i} is paused: press Play there.`:!1===t.played?"":`${i} plays on.`,t.restored?t.missing?`${e} has its own songs back, except ${As(t.missing)}.`:`${e} has its own songs back.`:"",!t.restored&&s?`${e}'s own songs are kept: "Put back" in its menu.`:""].filter(Boolean).join(" ")}reason({reason:t,who:e,service:i}){const s=this.name(e);switch(t){case"offline":return`${s} isn't answering.`;case"refused":return`${s} didn't accept that.`;case"empty":return`There is nothing to play on ${s}.`;case"app":return`This music comes from ${i?this._service(i):"an app"}. Choose the room in that app.`;case"cd":return"A CD plays only where it is.";case"no_service":return`${s} has no ${this._service(i)}, or isn't signed in to it.`;case"no_file":return`This song isn't in ${s}'s music library.`;case"no_song":return`${s} can't play this song.`;case"no_start":return`${s} didn't start to play.`;case"no_effect":return`${s} didn't react.`;case"too_old":return`${s} needs a newer Volumio for this.`;case"too_long":return`Sending the songs to ${s} took too long.`;case"grouped":return`${s} is in a group made in Volumio.`;case"group_first":return"End the group in Volumio first.";case"busy":return"One moment, please.";case"changed":return"Something has changed there. Please try again.";default:return"That didn't work."}}async _ask(t,e){const i=++this._sent;this._asked=this._now(),"list"!==t.op&&"look"!==t.op||(this._due=!1);const s=await this._request(t,e),o=!!s&&(404===s.status||["plugin_outdated","zones_off"].includes(s.body?.error));return{n:i,body:s&&200===s.status?s.body:null,none:o}}async refresh(){const{n:t,body:e,none:i}=await this._ask({op:this.shown&&!this.away?"look":"list"},this.away?1e4:6e3);return t<this._applied||(e&&Array.isArray(this.away?e.speakers?.items:e.zones)?(this._applied=t,this._misses=0,this.known=!0,this.reachable=!0,this.zones=this.away?[]:e.zones,this.speakers=e.speakers||{signedIn:null,items:[]},this.fromAway=!0===e.away,this.awayOpen=!0===e.awayOpen,this.job=e.job||null,this._onChange(),!0):(i?this.known=!1:this.reachable=++this._misses<2,this._onChange(),i))}hint(t,e,i){if("pushLitguiZones"===t)return this._due=!0,this._soon();const s=(Array.isArray(e)?e:[]).map(t=>t&&t.id).join(),o=this._seen.get(t)!==s;this._seen.set(t,s),o?this.refresh().then(e=>{e||this._seen.delete(t)}):i&&(this._due=!0,this._catchUp())}_catchUp(){this._due&&this._now()-this._asked>=xs&&this.refresh()}_soon(){this._catchUp(),this._due&&!this._later&&(this._later=setTimeout(()=>{this._later=null,this._soon()},xs-(this._now()-this._asked)))}tick(){this._catchUp();let t=!1;this.question?.until<=this._now()&&(this.question=null,t=!0);for(const[e,i]of this._notes)this._now()>=i.until&&(t=this._notes.delete(e));t&&this._onChange()}_say(t,e){e?this._notes.set(t,{text:e,until:this._now()+8e3}):this._notes.delete(t),this._onChange()}async _do(t,e,i,s=e=>this.reason({who:t,...e})){if(this.busy(t)&&("output"!==i.op||i.on||!this.turningOn(t)))return null;const o={text:e};this._running.set(t,o),this._notes.delete(t),this.question=null,this._onChange();const{body:a}=await this._ask(i,28e3);return this._running.get(t)!==o?null:(this._running.delete(t),a?a.ok?this._onChange():this._say(t,s(a)):this._say(t,"No answer. Check what's playing."),a&&a.ok?a:null)}cancel(){this.question=null,this._onChange()}confirm(){if(this.question&&this._now()-this.question.at>=500)return this.question.run()}_put(t){this.question={...t,at:this._now()},this._onChange()}async setPlaying(t,e){await this._do(t,e?"Starting…":"Pausing…",{op:e?"play":"pause",id:t}),await this.refresh()}volumeText({volume:t,fixed:e,muted:i},s){return i?`${s} is muted.`:e?`${s}'s volume is fixed. Its amplifier decides how loud it gets.`:`${s} will play at volume ${t}${t>=100?", its loudest":""}.`}async askMove(t,e){const i=await this._do(e,"Checking…",{op:"check",from:t,to:e});if(!i)return;const s=this.name(e),o=!i.muted&&!i.fixed,a=i.seconds>=2?` from ${Math.floor(i.seconds/60)}:${String(i.seconds%60).padStart(2,"0")}`:"";this._put({on:e,text:[`Play "${i.title}"${a} on ${s}${o?` at volume ${i.volume}${i.volume>=100?", its loudest":""}`:""}?`,o?"":this.volumeText(i,s),`${this.name(t)} pauses.${i.app?` ${this._service(i.app)} stops on ${s}.`:""}`,i.replaces?`${s}'s own ${As(i.replaces)} ${1===i.replaces?"is":"are"} replaced. You can put ${i.earlier?`the ${As(i.earlier)} from before`:1===i.replaces?"it":"them"} back for 12 hours.`:""].filter(Boolean),yes:"Play here",run:()=>this._start(e,{op:"move",plan:i.plan})})}askPutBack(t){const e=this.zones.find(e=>e.id===t);e&&e.kept&&this._put({on:t,text:[`Put back the ${As(e.kept.songs)} ${e.name} had before? What is in its queue now goes.`,e.kept.plays?this.volumeText(e,e.name):"Nothing starts to play."],yes:"Put back",run:()=>this._start(t,{op:"putBack",id:t})})}async _start(t,e){const i=await this._do(t,"Checking…",e);i&&(this.job=i.job),await this.refresh()}async setFromAway(t){await this._do("away","",{op:"away",on:t},()=>"That didn't work."),await this.refresh()}_loudText(t,e){const i=e?"It joins the music within seconds.":"It joins when the music starts.";return t.fixed?`${t.name}'s volume is fixed: its amplifier decides how loud it gets. ${i}`:null!==t.volume?`${ks(t)?`The loudest speaker in ${t.name}`:t.name} is set to volume ${t.volume}${t.volume>=100?", its loudest":""}${t.muted?", and muted":""}. ${i}`:`${t.name}'s volume isn't known.${t.last?` It was last at ${t.last}.`:""} ${i}`}_quietText(t){return`${null===t.volume?`${t.name} will play at volume 40 at most.`:t.volume>ws?`${t.name} is at ${t.volume}. It is turned down to 40 first.`:`${t.name} is at ${t.volume}.`} Anyone there will hear it.`}async turn(t,e,i=!1,s=!1){const o=this.speakers.items.find(e=>e.id===t);if(!o)return;if(e&&!i){const e="play"===this.self?.status;return void this._put({on:t,text:[this.away?this._quietText(o):this._loudText(o,e),this._otherText(o)].filter(Boolean),yes:"Turn on",run:()=>this.turn(t,!0,!0)})}let a=!1;await this._do(t,e?Ss:"Turning off…",{op:"output",id:t,on:e,...s&&{anyway:s}},t=>(a=this.away&&!s&&"in_use"===t.reason,a?"":this._turnReason(o,e,t))),a&&!this.question&&this.shown&&this._put({on:t,text:[e?this._anywayText(o):`Someone at home has switched ${o.name} on. Switch it off anyway?`],yes:e?"Turn on anyway":"Turn off anyway",until:this._now()+6e4,run:()=>this.turn(t,e,!0,!0)}),await this.refresh()}_anywayText(t){const e=this._other(t);return e?`Someone at home may be using ${t.name} or ${e.name}. Switch ${t.name} on anyway? The music there stops, and ${e.name} goes off.`:`Someone at home may be using ${t.name}. Switch it on anyway? The music there stops.`}_other(t){return this.speakers.items.find(e=>e.id!==t.id&&(e.on||e.starting))}_otherText(t){const e=this._other(t);return e?`${e.name} goes off.`:""}_turnReason(t,e,i){return{no_answer:`${t.name} didn't answer. Try again in a moment.`,cant_play:"Can't play from this player.",no_effect:e?`${t.name} didn't come on. Volumio needs Premium for this.`:`${t.name} didn't go off.`,no_volume:`${t.name} didn't say how loud it is. So it stays off.`,limit:`${t.name} couldn't be turned down to 40. So it stays off.`,in_use:`Someone at home may be using ${t.name}. So it stays off.`,play_first:`Someone at home may be using ${t.name}. Press Play first, then switch it on.`,wait_minute:"Try again in a minute.",wait_hour:"Try again in an hour.",off:e?"":"It is off.",fixed:`${t.name}'s volume can't be changed from here. So it stays off.`,grouped:"This player is in a group with other players. At home, end the group in Volumio first."}[i.reason]??this._speakerReason(i)}_speakerReason({reason:t}){return{gone:"This speaker isn't there any more.",fixed:"Its volume is fixed.",in_use:"Someone at home is using it.",group:$s,off:"It is off.",moved:"The volume was changed elsewhere. Please try again.",no_volume:this.away?"It doesn't report its volume.":"Set the volume in Google Home.",no_effect:"It didn't react.",limit:"From away LitGUI goes up to 40.",away_off:"This was switched off at home."}[t]||this.reason({reason:t})}onlyOff(t){return this.away&&"Speaker group"===t.kind}canLouder(t){return!this.away||t.volume<ws}async step(t,e){const i=this.speakers.items.find(e=>e.id===t);if(!i||null===i.volume)return!1;const s=await this._do(t,"",{op:"volume",id:t,step:e?2:-2,seen:i.volume},t=>this._speakerReason(t));return await this.refresh(),!!s}async mute(t,e){await this._do(t,"",{op:"mute",id:t,on:e},t=>this._speakerReason(t)),await this.refresh()}}const Ts="Home Assistant isn't answering. Your music works as usual.",Ls="The player isn't answering.",Ps="Not reachable",qs="Many receivers need “network standby” switched on in their own settings.",Es="No answer. Check the device.",Is="It hasn't reported back yet.",Ms="That took too long. Please tap again.",Vs="One moment, please.",Ds="Not available in LitGUI any more.",Rs="This source isn't there any more.",Us="The volume was changed elsewhere. Please tap again.",zs="LitGUI doesn't go louder here. The limit is set in Home Assistant.",Hs="Home Assistant reports a problem. Check the device.",Os="Started",Bs="These devices can't be used from away right now.",Ns={busy:Vs,too_fast:Vs,too_many:Vs,not_picked:Ds,not_allowed:Ds,not_offered:Ds,unavailable:"",ha_offline:"",too_coarse:"Its volume steps are too large for + in LitGUI.",unconfirmed:"The receiver doesn't answer. Use Mute or its own knob.",no_volume:"It doesn't report its volume right now.",away_off:"This isn't switched on for use away from home."},js=({status:t,body:e})=>[401,403,404].includes(t)||["home_off","plugin_outdated"].includes(e?.error);const Qs=t=>"off"===t.state||"standby"===t.state,Fs=t=>"unavailable"!==t.state,Gs=t=>Fs(t)&&!Qs(t)&&"unknown"!==t.state;function Zs(t,e,i){return"on"===e?Gs(t):"off"===e?Qs(t)||!Fs(t):t.source===i}const Ws={on:()=>"Turning on…",off:()=>"Turning off…",source:t=>`Switching to ${t}…`};function Ks(){const t=crypto.getRandomValues(new Uint8Array(16));return btoa(String.fromCharCode(...t)).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"")}class Ys{constructor({request:t,onChange:e,away:i=!1,now:s=()=>performance.now()}){this.away=i,this._request=t,this._onChange=e,this._now=s,this.link=null,this.items=[],this.ask=null,this.awayOn=null,this.lastAway=null,this.reachable=!0,this._clock=null,this._sent=0,this._applied=0,this._misses=0,this._running=new Map,this._notes=new Map}get offered(){return"ok"===this.link||"offline"===this.link||"paused"===this.link||"connecting"===this.link&&this.items.length>0}get usable(){return this.reachable&&"ok"===this.link}get message(){return this.reachable?"offline"===this.link?Ts:"paused"===this.link?Bs:"connecting"===this.link?"Connecting…":"":Ls}get waiting(){return this._running.size>0}busy(t,e){return this._running.has(`${t.key} ${e}`)}note(t){const e=this._running.get(`${t.key} main`);if(e&&Ws[e.act])return Ws[e.act](e.value);const i=this._notes.get(t.key);return i&&i.until>this._now()?i.text:""}async refresh(){const t=++this._sent,e=await this._request({op:"status"},this.away?1e4:5e3);await this._take(t,e&&200===e.status?e.body:null,e)}async decide(t,e){const i=await this._request("disconnect"===t?{op:t}:{op:t,ask:e},5e3);return this._take(++this._sent,i&&200===i.status?i.body:null,i),i&&409===i.status&&await this.refresh(),!!i&&(200===i.status||"disconnect"===t&&409===i.status)}_take(t,e,i){if(t<this._applied)return this.away&&(!1===e?.away||i&&js(i))?this.refresh():void 0;if(this.away){const t=this.items.length||"paused"===this.link?"paused":"none";!0!==e?.away&&(e=!1===e?.away||i&&js(i)?{link:t,items:[]}:null),e||(i=null)}if(!e||"string"!=typeof e.link||!Array.isArray(e.items))return i&&404===i.status?this.link=null:!i&&++this._misses>=2&&(this.reachable=!1),void this._onChange();this._applied=t,this._misses=0,this.reachable=!0,this.link=e.link,this.ask=e.ask||null,this.awayOn=e.away??null,this.lastAway=e.lastAway||null,"ok"===e.link?this.items=e.items:"offline"!==e.link&&"connecting"!==e.link&&(this.items=[]),this._clock="ok"===e.link?{t:e.clock,at:this._now(),boot:e.boot}:null;for(const[t,e]of this._running){if(void 0===e.until)continue;const i=this.items.find(t=>t.key===e.key);i&&!Zs(i,e.act,e.value)||this._running.delete(t)}this._onChange()}tick(){const t=this._now();for(const[e,i]of this._running)void 0===i.until||t<i.until||(this._running.delete(e),this._say(i.key,Is));for(const[e,i]of this._notes)t>=i.until&&this._notes.delete(e);this._onChange()}_say(t,e){e?this._notes.set(t,{text:e,until:this._now()+6e3}):this._notes.delete(t)}_refused(t){return js(t)?{outcome:"refused",reason:"away_off",state:{away:!1}}:429===t.status?{outcome:"refused",reason:"too_fast"}:{outcome:400===t.status?"refused":"unknown",reason:"failed"}}async tap(t,e,i){const s=`${t.key} ${(t=>"volume"===t||"mute"===t||"unmute"===t?"sound":"main")(e)}`;if(!this.usable||!this._clock||this._running.has(s))return!1;const o=this._now(),a={id:Ks(),key:t.key,do:e,at:Math.floor(this._clock.t+(o-this._clock.at)),boot:this._clock.boot};void 0!==i&&(a.value=i),"volume"===e&&(a.seen=t.vol);const r={key:t.key,act:e,value:i};this._running.set(s,r),this._notes.delete(t.key),this._onChange();let n=null;for(;;){const t=this.away?12e3:8e3-(this._now()-o),e=await this._request({op:"tap",tap:a},t);if(e){n=200===e.status&&e.body?e.body:this.away?this._refused(e):{outcome:400===e.status?"refused":"unknown",reason:"failed"};break}if(this.away||this._now()-o+400>=8e3)break;await new Promise(t=>setTimeout(t,400))}const{outcome:l,reason:c,state:d}=n||{outcome:"unknown"},u="ok"===l||"accepted"===l;return u&&Ws[e]?r.until=this._now()+45e3:this._running.delete(s),this._say(t.key,function(t,e,i){switch(t){case"ok":case"accepted":return"run"===i?Os:"";case"unchanged":return"max"===e||"too_small"===e?zs:"";case"stale":return"no_such_source"===e?Rs:Us;case"expired":return Ms;case"refused":return Ns[e]??Hs;default:return Es}}(l,c,e)),d&&"ok"===this.link?this._take(++this._sent,d):this._onChange(),u}}const Xs=new Set(["song","track","webradio","mywebradio","cuesong"]);function Js({type:t,service:e}={}){return/^(my)?(web)?radio-/.test(t||"")||["webradio","radio"].includes(e)&&!Xs.has(t)}function to(t,{aiRadio:e=!0}={}){const i=["album_card","track"].includes(t.context)&&Js(t)?[]:function(t){const e=[];"album"===t?(e.push({key:"play",label:"Play",icon:"mdi:play"}),e.push({key:"play_next",label:"Play Next",icon:"mdi:skip-next"}),e.push({key:"add_to_queue",label:"Add to Queue",icon:"mdi:playlist-plus"}),e.push({separator:!0}),e.push({key:"add_to_favorites",label:"Add to Favorites",icon:"mdi:heart-outline"}),e.push({key:"add_to_playlist",label:"Add to Playlist",icon:"mdi:playlist-music",submenu:!0}),e.push({separator:!0}),e.push({key:"go_to_album",label:"Go to Album",icon:"mdi:album"}),e.push({key:"go_to_artist",label:"Go to Artist",icon:"mdi:account-music"})):"album_card"===t?(e.push({key:"play",label:"Play",icon:"mdi:play"}),e.push({separator:!0}),e.push({key:"add_to_favorites",label:"Add to Favorites",icon:"mdi:heart-outline"}),e.push({key:"add_to_playlist",label:"Add to Playlist",icon:"mdi:playlist-music",submenu:!0}),e.push({separator:!0}),e.push({key:"go_to_album",label:"Go to Album",icon:"mdi:album"}),e.push({key:"go_to_artist",label:"Go to Artist",icon:"mdi:account-music"})):"queue"===t?(e.push({key:"play",label:"Play Now",icon:"mdi:play"}),e.push({key:"play_next",label:"Play Next",icon:"mdi:skip-next"}),e.push({key:"add_to_queue",label:"Add to Queue",icon:"mdi:playlist-plus"}),e.push({separator:!0}),e.push({key:"add_to_favorites",label:"Add to Favorites",icon:"mdi:heart-outline"}),e.push({key:"add_to_playlist",label:"Add to Playlist",icon:"mdi:playlist-music",submenu:!0}),e.push({separator:!0}),e.push({key:"go_to_album",label:"Go to Album",icon:"mdi:album"}),e.push({key:"go_to_artist",label:"Go to Artist",icon:"mdi:account-music"}),e.push({separator:!0}),e.push({key:"remove",label:"Remove",icon:"mdi:close"})):"playlist"===t?(e.push({key:"play",label:"Play",icon:"mdi:play"}),e.push({key:"enqueue",label:"Enqueue",icon:"mdi:playlist-plus"}),e.push({separator:!0}),e.push({key:"delete_playlist",label:"Delete Playlist",icon:"mdi:delete-outline"})):"favorite"===t?(e.push({key:"play",label:"Play Now",icon:"mdi:play"}),e.push({key:"add_to_queue",label:"Add to Queue",icon:"mdi:playlist-plus"}),e.push({separator:!0}),e.push({key:"remove_favorite",label:"Remove from Favorites",icon:"mdi:heart-off"}),e.push({separator:!0}),e.push({key:"go_to_album",label:"Go to Album",icon:"mdi:album"}),e.push({key:"go_to_artist",label:"Go to Artist",icon:"mdi:account-music"})):"history"===t?(e.push({key:"play",label:"Play Now",icon:"mdi:play"}),e.push({key:"add_to_queue",label:"Add to Queue",icon:"mdi:playlist-plus"}),e.push({separator:!0}),e.push({key:"add_to_favorites",label:"Add to Favorites",icon:"mdi:heart-outline"}),e.push({key:"add_to_playlist",label:"Add to Playlist",icon:"mdi:playlist-music",submenu:!0}),e.push({separator:!0}),e.push({key:"go_to_album",label:"Go to Album",icon:"mdi:album"}),e.push({key:"go_to_artist",label:"Go to Artist",icon:"mdi:account-music"})):(e.push({key:"play",label:"Play Now",icon:"mdi:play"}),e.push({key:"play_next",label:"Play Next",icon:"mdi:skip-next"}),e.push({key:"add_to_queue",label:"Add to Queue",icon:"mdi:playlist-plus"}),e.push({separator:!0}),e.push({key:"add_to_favorites",label:"Add to Favorites",icon:"mdi:heart-outline"}),e.push({key:"add_to_playlist",label:"Add to Playlist",icon:"mdi:playlist-music",submenu:!0}),e.push({separator:!0}),e.push({key:"go_to_album",label:"Go to Album",icon:"mdi:album"}),e.push({key:"go_to_artist",label:"Go to Artist",icon:"mdi:account-music"}));return e}(t.context);if(e&&Fi(t)){const t=i.findIndex(t=>t.separator);i.splice(-1===t?i.length:t,0,{key:"ai_radio",label:"Start AI Radio",icon:"mdi:creation"})}return i}const eo="litgui-page-pin",io="asked",so={wrong:"That's not the PIN.",changed:"The PIN was changed or removed in the meantime.",busy:"One moment, please. Then try again."};class oo{constructor({request:t,seal:e,onChange:i}){this._request=t,this._seal=e,this._onChange=i,this.known=!1,this.set=!1,this.address="",this.wait=0,this._key=null,this._stored=St(eo),this.asks=this._stored===io,this._sent=0,this._taken=0}_keep(t){this._stored=t,t?At(eo,t):Ct(eo)}get token(){const t=St(eo)||this._stored;return t===io?"":t||""}check(){return this._send({op:"status"},3e3)}async run(t,e,i=e){const s={op:t};if(void 0!==e){if(!/^\d{4,12}$/.test(e))return"A PIN has 4 to 12 digits.";if(e!==i)return"The two PINs aren't the same.";"enter"===t&&this._key||await this.check(),this._key&&(s.sealed=this._seal(e,this._key))}const o=await this._send(s,8e3);return 200===o?.status||("wait"!==o?.body?.error&&so[o?.body?.error]||(this.wait?"":"The player didn't do that. Try again."))}async _send(t,e){const i=St(eo)||this._stored;let s=++this._sent;const o=await this._request(i&&i!==io?{...t,token:i}:t,e);if("status"!==t.op&&(s=++this._sent),s<this._taken)return o;this._taken=s;const a=o?.body;return this.asks=!0===a?.ask,404===o?.status&&(St(eo)||this._stored)===io&&this._keep(""),"boolean"==typeof a?.set&&(this.known=!0,this.set=a.set&&!a.unknown,this.wait=a.wait,this._key=a.key,this.address=a.address,a.token?this._keep(a.token):this.set?a.ask&&i===(St(eo)||this._stored)&&this._keep(io):this._keep("")),this._onChange(),o}}customElements.define("volumio-now-playing",class extends rt{static get properties(){return{playerState:{type:String,attribute:"player-state"},title:{type:String},artist:{type:String},album:{type:String},albumArt:{type:String,attribute:"album-art"},quality:{type:Object},source:{type:String},isFavorite:{type:Boolean,attribute:"is-favorite"},stale:{type:Boolean,reflect:!0},noSeek:{type:Boolean,attribute:"no-seek"},duration:{type:Number},position:{type:Number},positionUpdatedAt:{type:String,attribute:"position-updated-at"},trackKey:{type:String,attribute:"track-key"},_dominantColor:{type:String,state:!0},_showLightbox:{type:Boolean,state:!0}}}static get styles(){return a`
      :host {
        display: block;
        height: 100%;
        position: relative;
        /* T70-S: the seek bar makes the content taller; on a short viewport (landscape phone) it
           scrolls instead of being cut off. */
        overflow-x: hidden;
        overflow-y: auto;
      }

      .container {
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        min-height: 100%;
        padding: var(--volumio-space-xl, 32px);
        position: relative;
        z-index: 1;
        box-sizing: border-box;
      }

      /* T70-W: stale state (page slept / socket dropped) until fresh state arrives */
      :host([stale]) .container,
      :host([stale]) .ultra-blur {
        opacity: 0.45;
        filter: grayscale(1);
        /* delayed: a resume check that answers at once does not flash */
        transition: opacity 0.2s 0.3s, filter 0.2s 0.3s;
      }
      .stale-hint {
        position: absolute;
        top: var(--volumio-space-md, 16px);
        left: 50%;
        transform: translateX(-50%);
        z-index: 2;
        padding: 4px 12px;
        border-radius: 12px;
        background: rgba(0, 0, 0, 0.6);
        color: var(--primary-text-color, #fff);
        font-size: 13px;
        font-style: italic;
        pointer-events: none;
        animation: stale-hint-in 0.2s 0.3s both;
      }
      @keyframes stale-hint-in {
        from { opacity: 0; }
        to { opacity: 1; }
      }

      /* ── UltraBlur background ──────────────────── */
      .ultra-blur {
        position: absolute;
        inset: 0;
        z-index: 0;
        pointer-events: none;
      }

      .ultra-blur-gradient {
        position: absolute;
        inset: 0;
        opacity: 0.5;
        filter: blur(120px);
        transition: background 1s ease;
      }

      .ultra-blur-overlay {
        position: absolute;
        inset: 0;
        background: radial-gradient(
          ellipse at center,
          transparent 30%,
          var(--primary-background-color, #121212) 100%
        );
      }

      /* ── Album art ─────────────────────────────── */
      .art-container {
        position: relative;
        margin-bottom: var(--volumio-space-lg, 24px);
        max-width: 400px;
        width: 50%;
        min-width: 200px;
        aspect-ratio: 1;
        cursor: pointer;
      }

      .art {
        width: 100%;
        height: 100%;
        border-radius: 6px;
        object-fit: cover;
        box-shadow: 0 4px 24px rgba(0, 0, 0, 0.5);
        transition: opacity 0.3s, box-shadow 4s ease;
      }

      .art.playing {
        animation: artPulse 4s ease-in-out infinite;
      }

      .art.paused {
        opacity: 0.85;
      }

      @keyframes artPulse {
        0%, 100% { box-shadow: 0 4px 24px rgba(0, 0, 0, 0.5); }
        50% { box-shadow: 0 6px 32px rgba(0, 0, 0, 0.6); }
      }

      .art-placeholder {
        width: 100%;
        height: 100%;
        border-radius: 6px;
        background: var(--card-background-color, #2a2a2a);
        display: flex;
        align-items: center;
        justify-content: center;
      }

      .art-placeholder litgui-icon {
        --mdc-icon-size: 80px;
        color: var(--secondary-text-color);
        opacity: 0.3;
      }

      /* ── Track info ────────────────────────────── */
      .info {
        text-align: center;
        max-width: 500px;
        width: 100%;
      }

      .title-row {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: var(--volumio-space-sm, 8px);
        margin-bottom: var(--volumio-space-sm, 8px);
      }

      .track-title {
        font-size: 24px;
        font-weight: 700;
        color: var(--primary-text-color);
        line-height: 1.3;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }

      .fav-btn {
        width: 36px;
        height: 36px;
        border-radius: 50%;
        border: none;
        background: transparent;
        cursor: pointer;
        display: flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
        padding: 0;
        transition: transform 0.3s ease;
      }

      .fav-btn:hover {
        transform: scale(1.1);
      }

      .fav-btn litgui-icon {
        --mdc-icon-size: 24px;
      }

      .fav-btn.active litgui-icon {
        color: #e91e63;
      }

      .fav-btn:not(.active) litgui-icon {
        color: var(--secondary-text-color);
      }

      .track-artist {
        font-size: 18px;
        font-weight: 500;
        color: var(--secondary-text-color);
        line-height: 1.3;
        margin-bottom: var(--volumio-space-xs, 4px);
        cursor: pointer;
      }

      .track-artist:hover {
        color: var(--primary-text-color);
        text-decoration: underline;
      }

      .track-album {
        font-size: 16px;
        color: var(--secondary-text-color);
        line-height: 1.3;
        margin-bottom: var(--volumio-space-md, 16px);
        cursor: pointer;
      }

      .track-album:hover {
        color: var(--primary-text-color);
        text-decoration: underline;
      }

      volumio-seek-bar {
        width: 100%;
        margin-bottom: var(--volumio-space-md, 16px);
      }

      @media (max-height: 520px) {
        /* a short viewport (landscape phone): cover on the left, info and seek bar on the right,
           so the seek bar stays on screen without scrolling */
        .container {
          flex-direction: row;
          gap: var(--volumio-space-lg, 24px);
          padding: var(--volumio-space-sm, 8px) var(--volumio-space-md, 16px);
        }
        .art-container {
          flex: none;
          width: auto;
          min-width: 0;
          height: 34vh;
          max-height: 160px;
          margin-bottom: 0;
        }
        .info {
          flex: 1;
          min-width: 0;
          max-width: 400px;
        }
        .title-row { margin-bottom: 2px; }
        .track-title { font-size: 20px; }
        .track-artist { font-size: 15px; }
        .track-album { font-size: 13px; margin-bottom: 4px; }
        volumio-seek-bar {
          --volumio-seek-hit: 32px;
          margin-bottom: 4px;
        }
      }

      .quality-row {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: var(--volumio-space-sm, 8px);
      }

      /* ── Empty / stopped state ─────────────────── */
      .empty-state {
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        min-height: 100%;
        box-sizing: border-box; /* the padding stays inside the host's height: nothing to scroll */
        padding: var(--volumio-space-xxl, 48px);
        text-align: center;
        gap: var(--volumio-space-md, 16px);
      }

      .empty-state litgui-icon {
        --mdc-icon-size: 48px;
        color: var(--secondary-text-color);
        opacity: 0.4;
      }

      .empty-state .message {
        font-size: 16px;
        color: var(--secondary-text-color);
      }

      .browse-btn {
        padding: 10px 24px;
        border-radius: 20px;
        border: none;
        background: var(--primary-color, #03a9f4);
        color: #fff;
        font-size: 14px;
        font-weight: 500;
        cursor: pointer;
        transition: opacity 0.2s;
      }

      .browse-btn:hover {
        opacity: 0.85;
      }

      /* ── Lightbox ──────────────────────────────── */
      .lightbox {
        position: fixed;
        inset: 0;
        z-index: 1000;
        display: flex;
        align-items: center;
        justify-content: center;
        background: rgba(0, 0, 0, 0.9);
        cursor: pointer;
      }

      .lightbox img {
        max-width: 90vw;
        max-height: 90vh;
        border-radius: 8px;
        box-shadow: 0 8px 48px rgba(0, 0, 0, 0.8);
      }

      @media (prefers-reduced-motion: reduce) {
        .art.playing {
          animation: none;
        }
      }

      /* ── Skeleton / loading state ──────────────── */
      @keyframes shimmer {
        0% { opacity: 0.3; }
        50% { opacity: 0.15; }
        100% { opacity: 0.3; }
      }

      .skeleton {
        display: flex;
        flex-direction: column;
        align-items: center;
        padding: var(--volumio-space-xxl, 48px);
        gap: var(--volumio-space-md, 16px);
      }

      .skeleton-art {
        width: 50%;
        max-width: 400px;
        min-width: 200px;
        aspect-ratio: 1;
        border-radius: 6px;
        background: var(--secondary-text-color, #888);
        animation: shimmer 1.4s ease-in-out infinite;
      }

      .skeleton-bar {
        height: 14px;
        border-radius: 4px;
        background: var(--secondary-text-color, #888);
        animation: shimmer 1.4s ease-in-out infinite;
      }

      .skeleton-bar.title { width: 60%; height: 22px; }
      .skeleton-bar.artist { width: 40%; }
      .skeleton-bar.album { width: 30%; }
    `}constructor(){super(),this.playerState="idle",this.title="",this.artist="",this.album="",this.albumArt="",this.quality=null,this.source="",this.isFavorite=!1,this.stale=!1,this.noSeek=!1,this.duration=0,this.position=0,this.positionUpdatedAt="",this.trackKey="",this._dominantColor=null,this._showLightbox=!1,this._canvas=null}updated(t){t.has("albumArt")&&this.albumArt&&this._extractDominantColor(this.albumArt)}render(){if("unavailable"===this.playerState)return this._renderSkeleton();return"playing"===this.playerState||"paused"===this.playerState||this.title?B`
      <div class="ultra-blur">
        <div
          class="ultra-blur-gradient"
          style="background: ${this._dominantColor?`radial-gradient(ellipse at 50% 40%, ${this._dominantColor} 0%, transparent 85%)`:"transparent"}"
        ></div>
        <div class="ultra-blur-overlay"></div>
      </div>

      ${this.stale?B`<div class="stale-hint" role="status">Updating…</div>`:""}

      <div class="container">
        <div class="art-container" @click=${this._toggleLightbox}>
          ${this.albumArt?B`<img
                class="art ${this.playerState}"
                src="${this.albumArt}"
                alt="Album art for ${this.album||this.title}"
                @error=${this._onArtError}
              />`:B`<div class="art-placeholder">
                <litgui-icon icon="mdi:music-note"></litgui-icon>
              </div>`}
        </div>

        <div class="info">
          <div class="title-row">
            <span class="track-title">${this.title||"—"}</span>
            <button
              class="fav-btn ${this.isFavorite?"active":""}"
              @click=${this._toggleFavorite}
              aria-label="${this.isFavorite?"Remove from favorites":"Add to favorites"}"
            >
              <litgui-icon icon="${this.isFavorite?"mdi:heart":"mdi:heart-outline"}"></litgui-icon>
            </button>
          </div>

          ${this.artist?B`
            <div class="track-artist" @click=${this._goToArtist}>${this.artist}</div>
          `:""}

          ${this.album?B`
            <div class="track-album" @click=${this._goToAlbum}>${this.album}</div>
          `:""}

          <volumio-seek-bar
            stacked
            collapse
            player-state="${this.playerState}"
            ?stale=${this.stale}
            ?no-seek=${this.noSeek}
            .duration=${this.duration}
            .position=${this.position}
            position-updated-at="${this.positionUpdatedAt}"
            track-key="${this.trackKey}"
          ></volumio-seek-bar>

          <div class="quality-row">
            <volumio-quality-badge .quality=${this.quality} size="large"></volumio-quality-badge>
            <volumio-source-badge .source=${this.source}></volumio-source-badge>
          </div>
        </div>
      </div>

      ${this._showLightbox&&this.albumArt?B`
        <div class="lightbox" @click=${this._toggleLightbox} @keydown=${this._onLightboxKey}>
          <img src="${this.albumArt}" alt="Full size album art" />
        </div>
      `:""}
    `:this._renderEmpty()}_renderEmpty(){return B`
      <div class="empty-state">
        <litgui-icon icon="mdi:music-note-off"></litgui-icon>
        <div class="message">Nothing playing</div>
        <button class="browse-btn" @click=${this._goToBrowse}>Browse Music</button>
      </div>
    `}_renderSkeleton(){return B`
      <div class="skeleton" aria-busy="true" aria-label="Loading">
        <div class="skeleton-art"></div>
        <div class="skeleton-bar title"></div>
        <div class="skeleton-bar artist"></div>
        <div class="skeleton-bar album"></div>
      </div>
    `}async _extractDominantColor(t){if(t)try{const e=new Image;e.src=t,await new Promise((t,i)=>{e.onload=t,e.onerror=i}),this._canvas||(this._canvas=document.createElement("canvas"));const i=this._canvas,s=i.getContext("2d",{willReadFrequently:!0}),o=10;i.width=o,i.height=o,s.drawImage(e,0,0,o,o);const a=s.getImageData(0,0,o,o).data;let r=0,n=0,l=0;const c=o*o;for(let t=0;t<a.length;t+=4)r+=a[t],n+=a[t+1],l+=a[t+2];r=Math.round(r/c),n=Math.round(n/c),l=Math.round(l/c);const d=Math.max(r,n,l)/255,u=Math.min(r,n,l)/255;let h=0,p=0,m=(d+u)/2;if(d!==u){const t=d-u;p=m>.5?t/(2-d-u):t/(d+u);const e=r/255,i=n/255,s=l/255;h=e===d?((i-s)/t+(i<s?6:0))/6:i===d?((s-e)/t+2)/6:((e-i)/t+4)/6}m=Math.max(m,.4),p=Math.min(1.3*p,1);const v=(t,e,i)=>(i<0&&(i+=1),i>1&&(i-=1),i<1/6?t+6*(e-t)*i:i<.5?e:i<2/3?t+(e-t)*(2/3-i)*6:t),g=m<.5?m*(1+p):m+p-m*p,_=2*m-g;r=Math.round(255*v(_,g,h+1/3)),n=Math.round(255*v(_,g,h)),l=Math.round(255*v(_,g,h-1/3)),this._dominantColor=`rgb(${r}, ${n}, ${l})`}catch{this._dominantColor=null}else this._dominantColor=null}_toggleFavorite(){this.dispatchEvent(new CustomEvent("volumio-toggle-favorite",{bubbles:!0,composed:!0}))}_toggleLightbox(){this._showLightbox=!this._showLightbox}_onLightboxKey(t){"Escape"===t.key&&(this._showLightbox=!1)}_goToArtist(){this.dispatchEvent(new CustomEvent("volumio-navigate",{detail:{view:"artist-detail",artist:this.artist},bubbles:!0,composed:!0}))}_goToAlbum(){this.dispatchEvent(new CustomEvent("volumio-navigate",{detail:{view:"album-detail",album:this.album},bubbles:!0,composed:!0}))}_goToBrowse(){this.dispatchEvent(new CustomEvent("volumio-navigate",{detail:{view:"browse"},bubbles:!0,composed:!0}))}_onArtError(t){t.target.style.display="none"}});const ao={mpd:"mdi:folder-music",webradio:"mdi:radio",podcast:"mdi:podcast",spotify:"mdi:spotify",spop:"mdi:spotify",youtube:"mdi:youtube",youtube2:"mdi:youtube",tidal:"mdi:music-box",qobuz:"mdi:music-box",music_service:"mdi:music-box"};customElements.define("volumio-browse-source-grid",class extends rt{static get properties(){return{sources:{type:Array},volumioUrl:{type:String,attribute:"volumio-url"},configEntryId:{type:String,attribute:"config-entry-id"}}}static get styles(){return a`
      :host {
        display: block;
        padding: var(--volumio-space-lg, 24px);
      }

      .grid {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(160px, 1fr));
        gap: var(--volumio-space-md, 16px);
        max-width: 960px;
      }

      .source-card {
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        aspect-ratio: 1;
        border-radius: 12px;
        background: var(--card-background-color, #1e1e1e);
        border: 1px solid var(--divider-color, rgba(255, 255, 255, 0.08));
        cursor: pointer;
        transition: transform 0.15s ease, box-shadow 0.15s ease, background 0.15s ease;
        padding: var(--volumio-space-md, 16px);
        gap: var(--volumio-space-sm, 8px);
        text-align: center;
      }

      .source-card:hover {
        transform: scale(1.03);
        background: var(--divider-color, rgba(255, 255, 255, 0.08));
        box-shadow: 0 4px 16px rgba(0, 0, 0, 0.3);
      }

      .source-icon {
        width: 64px;
        height: 64px;
        border-radius: 12px;
        overflow: hidden;
        display: flex;
        align-items: center;
        justify-content: center;
        background: var(--primary-background-color, #121212);
      }

      .source-icon img {
        width: 100%;
        height: 100%;
        object-fit: cover;
      }

      .source-icon litgui-icon {
        --mdc-icon-size: 32px;
        color: var(--secondary-text-color);
      }

      .source-name {
        font-size: 14px;
        font-weight: 500;
        color: var(--primary-text-color);
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        max-width: 100%;
      }

      .empty-state {
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        padding: var(--volumio-space-xxl, 48px);
        text-align: center;
        gap: var(--volumio-space-md, 16px);
      }

      .empty-state litgui-icon {
        --mdc-icon-size: 48px;
        color: var(--secondary-text-color);
        opacity: 0.3;
      }

      .empty-state .message {
        font-size: 16px;
        color: var(--secondary-text-color);
      }
    `}constructor(){super(),this.sources=[],this.volumioUrl=""}render(){return this.sources&&0!==this.sources.length?B`
      <div class="grid">
        ${this.sources.map(t=>this._renderSourceCard(t))}
      </div>
    `:B`
        <div class="empty-state">
          <litgui-icon icon="mdi:music-box-multiple-outline"></litgui-icon>
          <div class="message">No music sources configured</div>
        </div>
      `}_renderSourceCard(t){const e=ao[t.plugin_name]||ao[t.plugin_type]||"mdi:music-box",i=xt(t.albumart,this.volumioUrl,this.configEntryId);return B`
      <div
        class="source-card"
        @click=${()=>this._selectSource(t)}
        title="${t.name}"
      >
        <div class="source-icon">
          ${i?B`<img
                src="${i}"
                alt="${t.name}"
                @error=${this._onIconError}
              />`:B`<litgui-icon icon="${e}"></litgui-icon>`}
        </div>
        <div class="source-name">${t.name}</div>
      </div>
    `}_selectSource(t){this.dispatchEvent(new CustomEvent("volumio-source-select",{detail:{uri:t.uri,name:t.name,plugin_name:t.plugin_name},bubbles:!0,composed:!0}))}_onIconError(t){const e=t.target.parentElement;t.target.remove(),e.innerHTML='<litgui-icon icon="mdi:music-box"></litgui-icon>'}});const ro=new Map,no=new Map,lo=new Map,co=[];let uo=0;function ho(t,{timeoutMs:e=4e3}={}){if(!t)return Promise.reject(new Error("loadArt: empty url"));const i=ro.get(t);if(i)return i.refs++,Promise.resolve(i.blobUrl);const s=lo.get(t);if(void 0!==s){if(Date.now()<s)return Promise.reject(new Error("loadArt: recently failed: "+t));lo.delete(t)}let o=no.get(t);return o||(o=function(t,e){return new Promise((i,s)=>{co.push({url:t,timeoutMs:e,resolve:i,reject:s}),mo()})}(t,e).then(e=>(ro.set(t,{blobUrl:e,refs:0}),no.delete(t),e),e=>{throw lo.set(t,Date.now()+3e4),no.delete(t),e}),no.set(t,o)),o.then(e=>{const i=ro.get(t);return i&&i.refs++,e})}function po(t){if(!t)return;const e=ro.get(t);e&&(e.refs--,e.refs<=0&&(e.blobUrl!==t&&URL.revokeObjectURL(e.blobUrl),ro.delete(t)))}function mo(){for(;uo<5&&co.length>0;){const t=co.shift();uo++,go(t.url,t.timeoutMs).then(t.resolve,t.reject).finally(()=>{uo--,mo()})}}const vo=/^image\/(jpeg|png|gif|webp|avif|bmp|x-icon|vnd\.microsoft\.icon)$/;async function go(t,e){const i=new AbortController,s=setTimeout(()=>i.abort(),e);try{let e;try{e=await fetch(t,{signal:i.signal})}catch(e){if(!i.signal.aborted&&function(t){try{const e=new URL(t,location.href);return/^https?:$/.test(e.protocol)&&e.hostname!==location.hostname}catch{return!1}}(t))return t;throw e}if(!e.ok)throw 401===e.status&&"undefined"!=typeof document&&document.dispatchEvent(new CustomEvent("litgui-unauthorized")),new Error("loadArt: HTTP "+e.status+" for "+t);return await async function(t){const e=t.type.split(";")[0].trim().toLowerCase();return"image/svg+xml"===e?`data:image/svg+xml,${encodeURIComponent(await t.text())}`:URL.createObjectURL(vo.test(e)?t:t.slice(0,t.size,"application/octet-stream"))}(await e.blob())}finally{clearTimeout(s)}}customElements.define("litgui-art",class extends rt{static get properties(){return{src:{type:String},icon:{type:String},alt:{type:String},_state:{state:!0},_blobUrl:{state:!0}}}static get styles(){return a`
      :host {
        display: block;
        width: 100%;
        height: 100%;
        --mdc-icon-size: 48px;
      }

      img {
        width: 100%;
        height: 100%;
        object-fit: cover;
        display: block;
      }

      .placeholder {
        width: 100%;
        height: 100%;
        display: flex;
        align-items: center;
        justify-content: center;
      }

      .placeholder litgui-icon {
        color: var(--secondary-text-color);
        opacity: 0.3;
      }
    `}constructor(){super(),this.src="",this.icon="mdi:account-music",this.alt="",this._state="idle",this._blobUrl="",this._heldSrc="",this._observer=null,this._visible=!1}connectedCallback(){super.connectedCallback(),this._visible?this._load():this._observe()}disconnectedCallback(){super.disconnectedCallback(),this._teardownObserver(),this._release(),this._blobUrl="","loaded"===this._state&&(this._state="idle")}updated(t){t.has("src")&&void 0!==t.get("src")&&(this._release(),this._blobUrl="",this._state="idle",this._visible?this._load():this._observe())}render(){return"loaded"===this._state&&this._blobUrl?B`<img src="${this._blobUrl}" alt="${this.alt||""}" @error=${this._onError} />`:B`
      <div class="placeholder">
        <litgui-icon icon="${this.icon}"></litgui-icon>
      </div>
    `}_observe(){this._observer||("undefined"!=typeof IntersectionObserver?(this._observer=new IntersectionObserver(t=>{for(const e of t)if(e.isIntersecting){this._onVisible();break}},{rootMargin:"200px"}),this._observer.observe(this)):this._onVisible())}_teardownObserver(){this._observer&&(this._observer.disconnect(),this._observer=null)}_onVisible(){this._visible=!0,this._teardownObserver(),this._load()}async _load(){const t=this.src;if(t){if(this._heldSrc!==t||"loaded"!==this._state){this._state="loading";try{const e=await ho(t);if(this.src!==t||!this.isConnected)return void po(t);this._release(),this._heldSrc=t,this._blobUrl=e,this._state="loaded"}catch{this.src===t&&this.isConnected&&(this._state="error")}}}else this._state="idle"}_onError(){!function(t){if(!t)return;lo.set(t,Date.now()+3e4);const e=ro.get(t);e&&e.blobUrl!==t&&URL.revokeObjectURL(e.blobUrl),ro.delete(t)}(this._heldSrc),this._heldSrc="",this._blobUrl="",this._state="error"}_release(){this._heldSrc&&(po(this._heldSrc),this._heldSrc="")}});customElements.define("volumio-album-card",class extends rt{static get properties(){return{title:{type:String},artist:{type:String},albumart:{type:String},uri:{type:String},type:{type:String},quality:{type:Object},service:{type:String}}}static get styles(){return a`
      :host {
        display: block;
        width: 180px;
      }

      .card {
        cursor: pointer;
        border-radius: 6px;
        transition: transform 0.15s ease, box-shadow 0.15s ease;
        position: relative;
      }

      .card:hover {
        transform: scale(1.03);
      }

      .card:hover .play-overlay {
        opacity: 1;
      }

      .card:hover .art {
        box-shadow: 0 6px 20px rgba(0, 0, 0, 0.5);
      }

      .art-container {
        position: relative;
        width: 100%;
        aspect-ratio: 1;
        border-radius: 6px;
        overflow: hidden;
        background: var(--card-background-color, #2a2a2a);
      }

      .art {
        width: 100%;
        height: 100%;
        box-shadow: 0 2px 8px rgba(0, 0, 0, 0.3);
        transition: box-shadow 0.15s ease;
      }

      .play-overlay {
        position: absolute;
        inset: 0;
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 8px;
        background: rgba(0, 0, 0, 0.4);
        opacity: 0;
        transition: opacity 0.15s ease;
        border-radius: 6px;
      }

      .play-btn,
      .queue-btn {
        width: 44px;
        height: 44px;
        border-radius: 50%;
        border: none;
        cursor: pointer;
        display: flex;
        align-items: center;
        justify-content: center;
        box-shadow: 0 2px 8px rgba(0, 0, 0, 0.3);
      }

      .play-btn {
        background: var(--primary-color, #03a9f4);
        color: #fff;
      }

      .play-btn litgui-icon {
        --mdc-icon-size: 22px;
      }

      .queue-btn {
        width: 36px;
        height: 36px;
        background: rgba(255, 255, 255, 0.15);
        color: #fff;
      }

      .queue-btn:hover {
        background: rgba(255, 255, 255, 0.3);
      }

      .queue-btn litgui-icon {
        --mdc-icon-size: 18px;
      }

      .meta {
        padding: 8px 2px 0;
      }

      .card-title {
        font-size: 14px;
        font-weight: 600;
        color: var(--primary-text-color);
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        line-height: 1.3;
      }

      .card-artist {
        font-size: 13px;
        color: var(--secondary-text-color);
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        line-height: 1.3;
        margin-top: 2px;
      }

      .card-quality {
        margin-top: 4px;
      }

      /* Folder variant */
      .card.folder .art-container {
        background: var(--divider-color, rgba(255, 255, 255, 0.08));
      }
    `}constructor(){super(),this.title="",this.artist="",this.albumart="",this.uri="",this.type="folder",this.quality=null,this.service=""}render(){const t="folder"===this.type||"category"===this.type,e=t?"mdi:folder-music":"mdi:music-note",i=!Js(this),s=to({...this._getItemData(),context:"album_card"}).length>0;return B`
      <div class="card ${t?"folder":""}" @click=${this._onClick} @contextmenu=${this._onContextMenu}>
        <div class="art-container">
          <litgui-art
            class="art"
            src="${this.albumart||""}"
            icon="${e}"
            alt="${this.title}"
          ></litgui-art>
          ${i||s?B`<div class="play-overlay">
            ${i?B`<button class="play-btn" @click=${this._onPlay} title="Play">
              <litgui-icon icon="mdi:play"></litgui-icon>
            </button>`:""}
            ${s?B`<button class="queue-btn" @click=${this._onDotsClick} title="More actions">
              <litgui-icon icon="mdi:dots-vertical"></litgui-icon>
            </button>`:""}
          </div>`:""}
        </div>
        <div class="meta">
          <div class="card-title" title="${this.title}">${this.title||"Unknown"}</div>
          ${this.artist?B`<div class="card-artist" title="${this.artist}">${this.artist}</div>`:""}
          ${this.quality&&"unknown"!==this.quality.tier?B`<div class="card-quality">
                <volumio-quality-badge .quality=${this.quality} size="small"></volumio-quality-badge>
              </div>`:""}
        </div>
      </div>
    `}_getItemData(){return{uri:this.uri,title:this.title,artist:this.artist,albumart:this.albumart,type:this.type,service:this.service}}_onClick(t){t.target.closest(".play-btn")||this.dispatchEvent(new CustomEvent("volumio-card-click",{detail:this._getItemData(),bubbles:!0,composed:!0}))}_onPlay(t){t.stopPropagation(),this.dispatchEvent(new CustomEvent("volumio-card-play",{detail:this._getItemData(),bubbles:!0,composed:!0}))}_onDotsClick(t){t.stopPropagation(),t.preventDefault();const e=t.currentTarget.getBoundingClientRect();this._fireContextEvent(e.right,e.bottom)}_onContextMenu(t){t.preventDefault(),t.stopPropagation(),this._fireContextEvent(t.clientX,t.clientY)}_fireContextEvent(t,e){this.dispatchEvent(new CustomEvent("volumio-context-menu",{detail:{...this._getItemData(),x:t,y:e,context:"album_card"},bubbles:!0,composed:!0}))}});customElements.define("volumio-track-card",class extends rt{static get properties(){return{index:{type:Number},title:{type:String},artist:{type:String},album:{type:String},duration:{type:Number},uri:{type:String},albumart:{type:String},service:{type:String},type:{type:String},quality:{type:Object},isPlaying:{type:Boolean,attribute:"is-playing"},compact:{type:Boolean}}}static get styles(){return a`
      :host {
        display: block;
      }

      .row {
        display: grid;
        grid-template-columns: 40px 1fr 1fr 0.8fr auto 60px 32px;
        align-items: center;
        height: 48px;
        padding: 0 12px;
        cursor: pointer;
        transition: background 0.1s;
        position: relative;
        gap: 8px;
      }

      .row:hover {
        background: var(--divider-color, rgba(255, 255, 255, 0.06));
      }

      .row.playing {
        border-left: 3px solid var(--primary-color, #03a9f4);
      }

      .row.playing .cell-title {
        color: var(--primary-color, #03a9f4);
      }

      /* ── Cells ──────────────────────────── */
      .cell-num {
        font-size: 13px;
        color: var(--secondary-text-color);
        text-align: center;
        position: relative;
      }

      .cell-num .num-text {
        display: block;
      }

      .cell-num .play-icon {
        display: none;
        color: var(--primary-text-color);
      }

      .row:hover .cell-num .num-text {
        display: none;
      }

      .row:hover .cell-num .play-icon {
        display: block;
      }

      .row.playing .cell-num .num-text {
        display: none;
      }

      .row.playing .cell-num .eq-icon {
        display: block;
        color: var(--primary-color, #03a9f4);
      }

      .row.playing:not(:hover) .cell-num .play-icon {
        display: none;
      }

      .eq-icon {
        display: none;
      }

      .cell-num litgui-icon {
        --mdc-icon-size: 18px;
      }

      .cell-title {
        font-size: 14px;
        font-weight: 500;
        color: var(--primary-text-color);
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }

      .cell-artist,
      .cell-album {
        font-size: 13px;
        color: var(--secondary-text-color);
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }

      .cell-quality {
        display: flex;
        align-items: center;
        justify-content: flex-end;
      }

      .cell-duration {
        font-size: 13px;
        color: var(--secondary-text-color);
        text-align: right;
        font-variant-numeric: tabular-nums;
      }

      .cell-context {
        display: flex;
        align-items: center;
        justify-content: center;
        opacity: 0;
        transition: opacity 0.1s;
      }

      .row:hover .cell-context {
        opacity: 1;
      }

      .context-btn {
        width: 28px;
        height: 28px;
        border-radius: 50%;
        border: none;
        background: transparent;
        color: var(--secondary-text-color);
        cursor: pointer;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 0;
      }

      .context-btn:hover {
        background: var(--divider-color, rgba(255, 255, 255, 0.08));
        color: var(--primary-text-color);
      }

      .context-btn litgui-icon {
        --mdc-icon-size: 18px;
      }

      /* ── Compact mode (browse — no quality/time/album) ── */
      .row.compact {
        grid-template-columns: 40px 1.5fr 1fr 32px;
      }

      .row.compact .cell-quality,
      .row.compact .cell-duration,
      .row.compact .cell-album {
        display: none;
      }

      /* ── Responsive (hide album & quality) ── */
      @media (max-width: 768px) {
        .row {
          grid-template-columns: 40px 1fr 0.8fr 60px 32px;
        }
        .cell-album,
        .cell-quality {
          display: none;
        }
      }

      @media (max-width: 480px) {
        .row {
          grid-template-columns: 32px 1fr 50px;
          gap: 4px;
        }
        .cell-artist,
        .cell-album,
        .cell-quality,
        .cell-context {
          display: none;
        }
      }
    `}constructor(){super(),this.index=0,this.title="",this.artist="",this.album="",this.duration=0,this.uri="",this.albumart="",this.service="",this.type="song",this.quality=null,this.isPlaying=!1,this.compact=!1}render(){return B`
      <div
        class="row ${this.isPlaying?"playing":""} ${this.compact?"compact":""}"
        @click=${this._onClick}
        @contextmenu=${this._onContextMenu}
      >
        <div class="cell-num">
          <span class="num-text">${this.index||""}</span>
          <litgui-icon class="play-icon" icon="mdi:play"></litgui-icon>
          <litgui-icon class="eq-icon" icon="mdi:equalizer"></litgui-icon>
        </div>
        <div class="cell-title" title="${this.title}">${this.title||"—"}</div>
        <div class="cell-artist" title="${this.artist}">${this.artist||""}</div>
        <div class="cell-album" title="${this.album}">${this.album||""}</div>
        <div class="cell-quality">
          ${this.quality&&"unknown"!==this.quality.tier?B`<volumio-quality-badge .quality=${this.quality} size="small"></volumio-quality-badge>`:""}
        </div>
        <div class="cell-duration">${this.duration?yt(this.duration):""}</div>
        <div class="cell-context">
          ${to({...this._getItemData(),context:"track"}).length?B`<button class="context-btn" @click=${this._onDotsClick} title="More actions">
            <litgui-icon icon="mdi:dots-vertical"></litgui-icon>
          </button>`:""}
        </div>
      </div>
    `}_getItemData(){return{uri:this.uri,title:this.title,artist:this.artist,album:this.album,albumart:this.albumart,service:this.service,type:this.type,index:this.index}}_onClick(){this.dispatchEvent(new CustomEvent("volumio-track-click",{detail:this._getItemData(),bubbles:!0,composed:!0}))}_onDotsClick(t){t.stopPropagation(),t.preventDefault();const e=t.currentTarget.getBoundingClientRect();this._fireContextEvent(e.right,e.bottom)}_onContextMenu(t){t.preventDefault(),t.stopPropagation(),this._fireContextEvent(t.clientX,t.clientY)}_fireContextEvent(t,e){this.dispatchEvent(new CustomEvent("volumio-context-menu",{detail:{...this._getItemData(),x:t,y:e,context:"track"},bubbles:!0,composed:!0}))}});customElements.define("volumio-browse-list",class extends rt{static get properties(){return{items:{type:Array},viewMode:{type:String,attribute:"view-mode"},loading:{type:Boolean},currentUri:{type:String,attribute:"current-uri"},volumioUrl:{type:String,attribute:"volumio-url"},configEntryId:{type:String,attribute:"config-entry-id"},_displayCount:{type:Number,state:!0}}}static get styles(){return a`
      :host {
        display: block;
        padding: var(--volumio-space-lg, 24px);
      }

      /* ── Toolbar ──────────────────────────── */
      .toolbar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        margin-bottom: var(--volumio-space-md, 16px);
        gap: var(--volumio-space-sm, 8px);
      }

      .item-count {
        font-size: 13px;
        color: var(--secondary-text-color);
      }

      .toolbar-actions {
        display: flex;
        align-items: center;
        gap: var(--volumio-space-xs, 4px);
      }

      .view-btn {
        width: 36px;
        height: 36px;
        border-radius: 6px;
        border: none;
        background: transparent;
        color: var(--secondary-text-color);
        cursor: pointer;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 0;
      }

      .view-btn:hover {
        background: var(--divider-color, rgba(255, 255, 255, 0.08));
      }

      .view-btn.active {
        color: var(--primary-color, #03a9f4);
        background: var(--divider-color, rgba(255, 255, 255, 0.08));
      }

      .view-btn litgui-icon {
        --mdc-icon-size: 20px;
      }

      /* ── Grid layout ──────────────────────── */
      .browse-grid {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
        gap: var(--volumio-space-md, 16px);
      }

      /* ── List layout ──────────────────────── */
      .browse-list {
        border: 1px solid var(--divider-color, rgba(255, 255, 255, 0.06));
        border-radius: 8px;
        overflow: hidden;
      }

      .list-header {
        display: grid;
        grid-template-columns: 40px 1fr 1fr 0.8fr auto 60px 32px;
        align-items: center;
        height: 36px;
        padding: 0 12px;
        gap: 8px;
        font-size: 11px;
        font-weight: 600;
        text-transform: uppercase;
        letter-spacing: 0.5px;
        color: var(--secondary-text-color);
        border-bottom: 1px solid var(--divider-color, rgba(255, 255, 255, 0.06));
        background: var(--card-background-color, #1e1e1e);
      }

      .list-header .hdr-duration {
        text-align: right;
      }

      /* ── Load more ────────────────────────── */
      .load-more {
        display: flex;
        justify-content: center;
        padding: var(--volumio-space-lg, 24px);
      }

      .load-more-btn {
        padding: 10px 32px;
        border-radius: 20px;
        border: 1px solid var(--divider-color, rgba(255, 255, 255, 0.12));
        background: transparent;
        color: var(--primary-text-color);
        font-size: 14px;
        cursor: pointer;
        transition: background 0.15s;
      }

      .load-more-btn:hover {
        background: var(--divider-color, rgba(255, 255, 255, 0.08));
      }

      /* ── Loading skeleton ─────────────────── */
      @keyframes shimmer {
        0% { opacity: 0.3; }
        50% { opacity: 0.15; }
        100% { opacity: 0.3; }
      }

      .skeleton-grid {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
        gap: var(--volumio-space-md, 16px);
      }

      .skeleton-card {
        aspect-ratio: 1;
        border-radius: 6px;
        background: var(--secondary-text-color, #888);
        animation: shimmer 1.4s ease-in-out infinite;
      }

      .skeleton-row {
        height: 48px;
        border-radius: 4px;
        margin-bottom: 4px;
        background: var(--secondary-text-color, #888);
        animation: shimmer 1.4s ease-in-out infinite;
      }

      .empty-state {
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        padding: var(--volumio-space-xxl, 48px);
        text-align: center;
        gap: var(--volumio-space-md, 16px);
      }

      .empty-state litgui-icon {
        --mdc-icon-size: 48px;
        color: var(--secondary-text-color);
        opacity: 0.3;
      }

      .empty-state .message {
        font-size: 16px;
        color: var(--secondary-text-color);
      }

      /* ── Alpha index ──────────────────────── */
      .browse-content {
        position: relative;
      }

      .alpha-index {
        position: fixed;
        right: 8px;
        top: 50%;
        transform: translateY(-50%);
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 0;
        z-index: 50;
        padding: 4px 2px;
        border-radius: 12px;
        background: var(--card-background-color, rgba(30, 30, 30, 0.9));
        border: 1px solid var(--divider-color, rgba(255, 255, 255, 0.08));
        box-shadow: 0 2px 8px rgba(0, 0, 0, 0.3);
      }

      /* When queue panel is pinned (>= 1400px), offset alpha index */
      @media (min-width: 1400px) {
        .alpha-index {
          right: 340px;
        }
      }

      .alpha-letter {
        width: 22px;
        height: 18px;
        display: flex;
        align-items: center;
        justify-content: center;
        font-size: 11px;
        font-weight: 600;
        color: var(--secondary-text-color);
        cursor: pointer;
        border-radius: 4px;
        user-select: none;
        transition: color 0.1s, background 0.1s;
      }

      .alpha-letter:hover {
        color: var(--primary-text-color);
        background: var(--divider-color, rgba(255, 255, 255, 0.08));
      }

      .alpha-letter.active {
        color: var(--primary-color, #03a9f4);
      }

      .alpha-letter.disabled {
        opacity: 0.2;
        cursor: default;
      }

      .alpha-letter.disabled:hover {
        color: var(--secondary-text-color);
        background: transparent;
      }

      @media (max-width: 768px) {
        .list-header {
          grid-template-columns: 40px 1fr 0.8fr 60px 32px;
        }
        .list-header .hdr-album,
        .list-header .hdr-quality {
          display: none;
        }
      }
    `}constructor(){super(),this.items=[],this.viewMode=St("volumio-browse-view","grid"),this.loading=!1,this.currentUri="",this.volumioUrl="",this._displayCount=100}render(){if(this.loading)return this._renderSkeleton();if(!this.items||0===this.items.length)return B`
        <div class="empty-state">
          <litgui-icon icon="mdi:folder-open-outline"></litgui-icon>
          <div class="message">No items found</div>
        </div>
      `;const t=this.items.slice(0,this._displayCount),e=this.items.length>this._displayCount,i=this.items.length>20,s=i?this._buildAlphaMap():null;return B`
      <div class="toolbar">
        <span class="item-count">${this.items.length} item${1!==this.items.length?"s":""}</span>
        <div class="toolbar-actions">
          <button
            class="view-btn ${"grid"===this.viewMode?"active":""}"
            @click=${()=>this._setViewMode("grid")}
            title="Grid view"
          >
            <litgui-icon icon="mdi:view-grid"></litgui-icon>
          </button>
          <button
            class="view-btn ${"list"===this.viewMode?"active":""}"
            @click=${()=>this._setViewMode("list")}
            title="List view"
          >
            <litgui-icon icon="mdi:view-list"></litgui-icon>
          </button>
        </div>
      </div>

      <div class="browse-content">
        ${"grid"===this.viewMode?this._renderGrid(t):this._renderList(t)}

        ${e?B`
          <div class="load-more">
            <button class="load-more-btn" @click=${this._loadMore}>
              Show more (${this.items.length-this._displayCount} remaining)
            </button>
          </div>
        `:""}

        ${i?this._renderAlphaIndex(s):""}
      </div>
    `}updated(t){t.has("items")&&(this._displayCount=100)}_renderGrid(t){return B`
      <div class="browse-grid">
        ${t.map(t=>{const e=xt(t.albumart,this.volumioUrl,this.configEntryId),i=this._getItemLetter(t);return B`
            <volumio-album-card
              data-letter="${i}"
              title="${t.title||t.name||""}"
              artist="${t.artist||""}"
              albumart="${e}"
              uri="${t.uri||""}"
              type="${t.type||"folder"}"
              service="${t.service||""}"
              @volumio-card-click=${this._onItemClick}
              @volumio-card-play=${this._onItemPlay}
            ></volumio-album-card>
          `})}
      </div>
    `}_renderList(t){const e=!t.some(t=>t.duration>0);return B`
      <div class="browse-list">
        <div class="list-header" style="grid-template-columns: ${e?"40px 1.5fr 1fr 32px":"40px 1fr 1fr 0.8fr auto 60px 32px"};">
          <span>#</span>
          <span>Title</span>
          <span>Artist</span>
          ${e?"":B`
            <span class="hdr-album">Album</span>
            <span class="hdr-quality">Quality</span>
            <span class="hdr-duration">Time</span>
          `}
          <span></span>
        </div>
        ${t.map((t,i)=>{const s=xt(t.albumart,this.volumioUrl,this.configEntryId),o=_t(t),a=this._getItemLetter(t);return B`
            <volumio-track-card
              data-letter="${a}"
              .index=${i+1}
              title="${t.title||t.name||""}"
              artist="${t.artist||""}"
              album="${t.album||""}"
              .duration=${t.duration||0}
              uri="${t.uri||""}"
              albumart="${s}"
              service="${t.service||""}"
              type="${t.type||"folder"}"
              .quality=${o}
              ?compact=${e}
              ?is-playing=${this.currentUri&&t.uri===this.currentUri}
              @volumio-track-click=${this._onItemClick}
            ></volumio-track-card>
          `})}
      </div>
    `}_renderSkeleton(){return B`
      <div class="skeleton-grid" aria-busy="true" aria-label="Loading">
        ${Array(12).fill(0).map(()=>B`<div class="skeleton-card"></div>`)}
      </div>
    `}_setViewMode(t){this.viewMode=t,At("volumio-browse-view",t),this.dispatchEvent(new CustomEvent("volumio-view-mode-change",{detail:{mode:t},bubbles:!0,composed:!0}))}_loadMore(){this._displayCount+=100}_onItemClick(t){t.stopPropagation();const e=t.detail;this.dispatchEvent(new CustomEvent("volumio-item-click",{detail:e,bubbles:!0,composed:!0}))}_onItemPlay(t){t.stopPropagation();const e=t.detail;this.dispatchEvent(new CustomEvent("volumio-item-play",{detail:e,bubbles:!0,composed:!0}))}_getItemLetter(t){const e=(t.title||t.name||"").trim();if(!e)return"#";const i=e.charAt(0).toUpperCase();return/[A-Z]/.test(i)?i:"#"}_buildAlphaMap(){const t=new Set;for(const e of this.items)t.add(this._getItemLetter(e));return t}_renderAlphaIndex(t){const e=["#",..."ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("")];return B`
      <div class="alpha-index">
        ${e.map(e=>{const i=t.has(e);return B`
            <div
              class="alpha-letter ${i?"":"disabled"}"
              @click=${()=>i&&this._scrollToLetter(e)}
            >${e}</div>
          `})}
      </div>
    `}_scrollToLetter(t){if(this._displayCount<this.items.length){const e=this.items.findIndex(e=>this._getItemLetter(e)===t);e>=this._displayCount&&(this._displayCount=Math.min(e+50,this.items.length))}this.updateComplete.then(()=>{const e=this.shadowRoot.querySelector(`[data-letter="${t}"]`);e&&e.scrollIntoView({behavior:"smooth",block:"start"})})}});customElements.define("volumio-album-detail",class extends rt{static get properties(){return{albumTitle:{type:String,attribute:"album-title"},albumArtist:{type:String,attribute:"album-artist"},albumArt:{type:String,attribute:"album-art"},albumUri:{type:String,attribute:"album-uri"},albumService:{type:String,attribute:"album-service"},tracks:{type:Array},loading:{type:Boolean},emptyText:{type:String,attribute:"empty-text"},currentUri:{type:String,attribute:"current-uri"},quality:{type:Object},volumioUrl:{type:String,attribute:"volumio-url"},configEntryId:{type:String,attribute:"config-entry-id"},story:{type:String},credits:{type:Array,attribute:!1},storyLoading:{type:Boolean,attribute:"story-loading"},creditsLoading:{type:Boolean,attribute:"credits-loading"},_storyExpanded:{type:Boolean,state:!0},_creditsExpanded:{type:Boolean,state:!0}}}static get styles(){return a`
      :host {
        display: block;
        padding: var(--volumio-space-lg, 24px);
      }

      /* ── Header ──────────────────────────── */
      .album-header {
        display: flex;
        gap: var(--volumio-space-lg, 24px);
        margin-bottom: var(--volumio-space-xl, 32px);
      }

      .album-art-container {
        flex-shrink: 0;
        width: 250px;
        height: 250px;
        border-radius: 6px;
        overflow: hidden;
        box-shadow: 0 4px 24px rgba(0, 0, 0, 0.4);
      }

      .album-art-container img {
        width: 100%;
        height: 100%;
        object-fit: cover;
        display: block;
      }

      .album-art-placeholder {
        width: 100%;
        height: 100%;
        background: var(--card-background-color, #2a2a2a);
        display: flex;
        align-items: center;
        justify-content: center;
      }

      .album-art-placeholder litgui-icon {
        --mdc-icon-size: 64px;
        color: var(--secondary-text-color);
        opacity: 0.3;
      }

      .album-meta {
        display: flex;
        flex-direction: column;
        justify-content: flex-end;
        gap: var(--volumio-space-xs, 4px);
        min-width: 0;
      }

      .meta-type {
        font-size: 12px;
        font-weight: 600;
        text-transform: uppercase;
        letter-spacing: 0.5px;
        color: var(--secondary-text-color);
      }

      .album-name {
        font-size: 28px;
        font-weight: 700;
        color: var(--primary-text-color);
        line-height: 1.2;
        overflow: hidden;
        text-overflow: ellipsis;
        display: -webkit-box;
        -webkit-line-clamp: 2;
        -webkit-box-orient: vertical;
      }

      .album-artist-link {
        font-size: 16px;
        color: var(--secondary-text-color);
        cursor: pointer;
        transition: color 0.15s;
      }

      .album-artist-link:hover {
        color: var(--primary-text-color);
        text-decoration: underline;
      }

      .meta-details {
        display: flex;
        align-items: center;
        gap: var(--volumio-space-sm, 8px);
        flex-wrap: wrap;
        margin-top: var(--volumio-space-xs, 4px);
      }

      .meta-details .detail {
        font-size: 13px;
        color: var(--secondary-text-color);
      }

      .meta-details .sep {
        color: var(--secondary-text-color);
        opacity: 0.4;
      }

      .album-actions {
        display: flex;
        gap: var(--volumio-space-sm, 8px);
        margin-top: var(--volumio-space-md, 16px);
      }

      .action-btn {
        padding: 10px 24px;
        border-radius: 20px;
        border: none;
        font-size: 14px;
        font-weight: 500;
        cursor: pointer;
        display: flex;
        align-items: center;
        gap: 6px;
        transition: opacity 0.15s;
      }

      .action-btn:hover {
        opacity: 0.85;
      }

      .action-btn litgui-icon {
        --mdc-icon-size: 20px;
      }

      .action-btn.primary {
        background: var(--primary-color, #03a9f4);
        color: #fff;
      }

      .action-btn.secondary {
        background: var(--divider-color, rgba(255, 255, 255, 0.12));
        color: var(--primary-text-color);
      }

      /* ── Track list ──────────────────────── */
      .track-list {
        border: 1px solid var(--divider-color, rgba(255, 255, 255, 0.06));
        border-radius: 8px;
        overflow: hidden;
      }

      .track-list-header {
        display: grid;
        grid-template-columns: 40px 1fr 1fr 0.8fr auto 60px 32px;
        align-items: center;
        height: 36px;
        padding: 0 12px;
        gap: 8px;
        font-size: 11px;
        font-weight: 600;
        text-transform: uppercase;
        letter-spacing: 0.5px;
        color: var(--secondary-text-color);
        border-bottom: 1px solid var(--divider-color, rgba(255, 255, 255, 0.06));
        background: var(--card-background-color, #1e1e1e);
      }

      .track-list-header .hdr-duration {
        text-align: right;
      }

      /* ── Story (About this album) ────────── */
      .section {
        margin-top: var(--volumio-space-xl, 32px);
      }

      .section-title {
        font-size: 18px;
        font-weight: 600;
        color: var(--primary-text-color);
        margin-bottom: var(--volumio-space-md, 16px);
      }

      .story-text {
        font-size: 14px;
        line-height: 1.6;
        color: var(--primary-text-color);
        white-space: pre-wrap;
      }

      .story-toggle {
        margin-top: var(--volumio-space-sm, 8px);
        background: none;
        border: none;
        padding: 0;
        font-size: 13px;
        font-weight: 500;
        color: var(--primary-color, #03a9f4);
        cursor: pointer;
      }

      .story-toggle:hover {
        text-decoration: underline;
      }

      /* ── Credits ──────────────────────────── */
      .credits-list {
        display: flex;
        flex-direction: column;
        gap: var(--volumio-space-sm, 8px);
      }

      .credit-row {
        display: grid;
        grid-template-columns: minmax(140px, 30%) 1fr;
        gap: var(--volumio-space-md, 16px);
        font-size: 14px;
        line-height: 1.5;
      }

      .credit-key {
        color: var(--secondary-text-color);
        text-transform: capitalize;
      }

      .credit-values {
        color: var(--primary-text-color);
      }

      .credit-name {
        cursor: pointer;
        transition: color 0.15s;
      }

      .credit-name:hover {
        color: var(--primary-color, #03a9f4);
        text-decoration: underline;
      }

      .credits-toggle {
        margin-top: var(--volumio-space-sm, 8px);
        background: none;
        border: none;
        padding: 0;
        font-size: 13px;
        font-weight: 500;
        color: var(--primary-color, #03a9f4);
        cursor: pointer;
      }

      .credits-toggle:hover {
        text-decoration: underline;
      }

      /* ── Section skeletons ────────────────── */
      .skeleton-bar.w-full,
      .skeleton-bar.w-90,
      .skeleton-bar.w-75,
      .skeleton-bar.w-60 {
        height: 14px;
        border-radius: 4px;
        background: var(--secondary-text-color, #888);
        animation: shimmer 1.4s ease-in-out infinite;
        margin-bottom: 8px;
      }

      .skeleton-bar.w-full { width: 100%; }
      .skeleton-bar.w-90 { width: 90%; }
      .skeleton-bar.w-75 { width: 75%; }
      .skeleton-bar.w-60 { width: 60%; }

      .skeleton-credit-row {
        display: grid;
        grid-template-columns: minmax(140px, 30%) 1fr;
        gap: var(--volumio-space-md, 16px);
        margin-bottom: 8px;
      }

      .skeleton-credit-key,
      .skeleton-credit-values {
        height: 14px;
        border-radius: 4px;
        background: var(--secondary-text-color, #888);
        animation: shimmer 1.4s ease-in-out infinite;
      }

      .skeleton-credit-key { width: 60%; }
      .skeleton-credit-values { width: 80%; }

      @media (max-width: 768px) {
        .credit-row,
        .skeleton-credit-row {
          grid-template-columns: 1fr;
          gap: 2px;
        }
      }

      /* ── Loading skeleton ─────────────────── */
      @keyframes shimmer {
        0% { opacity: 0.3; }
        50% { opacity: 0.15; }
        100% { opacity: 0.3; }
      }

      .skeleton-header {
        display: flex;
        gap: var(--volumio-space-lg, 24px);
        margin-bottom: var(--volumio-space-xl, 32px);
      }

      .skeleton-art {
        width: 250px;
        height: 250px;
        border-radius: 6px;
        background: var(--secondary-text-color, #888);
        animation: shimmer 1.4s ease-in-out infinite;
        flex-shrink: 0;
      }

      .skeleton-meta {
        flex: 1;
        display: flex;
        flex-direction: column;
        justify-content: flex-end;
        gap: 8px;
      }

      .skeleton-bar {
        border-radius: 4px;
        background: var(--secondary-text-color, #888);
        animation: shimmer 1.4s ease-in-out infinite;
      }

      .skeleton-bar.title { width: 60%; height: 28px; }
      .skeleton-bar.artist { width: 30%; height: 16px; }
      .skeleton-bar.detail { width: 45%; height: 14px; }

      .skeleton-tracks {
        display: flex;
        flex-direction: column;
        gap: 4px;
      }

      .skeleton-track {
        height: 48px;
        border-radius: 4px;
        background: var(--secondary-text-color, #888);
        animation: shimmer 1.4s ease-in-out infinite;
      }

      /* ── Responsive ──────────────────────── */
      @media (max-width: 768px) {
        .album-header {
          flex-direction: column;
          align-items: center;
          text-align: center;
        }

        .album-art-container {
          width: 200px;
          height: 200px;
        }

        .album-meta {
          align-items: center;
        }

        .album-actions {
          justify-content: center;
        }

        .track-list-header {
          grid-template-columns: 40px 1fr 0.8fr 60px 32px;
        }

        .track-list-header .hdr-album,
        .track-list-header .hdr-quality {
          display: none;
        }
      }
    `}constructor(){super(),this.albumTitle="",this.albumArtist="",this.albumArt="",this.albumUri="",this.albumService="",this.tracks=[],this.loading=!1,this.emptyText="",this.currentUri="",this.quality=null,this.volumioUrl="",this.story=null,this.credits=[],this.storyLoading=!1,this.creditsLoading=!1,this._storyExpanded=!1,this._creditsExpanded=!1}updated(t){(t.has("albumTitle")||t.has("albumArtist")||t.has("story")||t.has("credits"))&&(this._storyExpanded=!1,this._creditsExpanded=!1)}render(){if(this.loading)return this._renderSkeleton();const t=this.tracks.length,e=this.tracks.reduce((t,e)=>t+(e.duration||0),0);return B`
      <div class="album-header">
        <div class="album-art-container">
          ${this.albumArt?B`<img src="${xt(this.albumArt,this.volumioUrl,this.configEntryId)}" alt="${this.albumTitle}" @error=${this._onArtError} />`:B`<div class="album-art-placeholder">
                <litgui-icon icon="mdi:album"></litgui-icon>
              </div>`}
        </div>
        <div class="album-meta">
          <span class="meta-type">Album</span>
          <div class="album-name">${this.albumTitle||"Unknown Album"}</div>
          ${this.albumArtist?B`<span class="album-artist-link" @click=${this._goToArtist}>
                ${this.albumArtist}
              </span>`:""}
          <div class="meta-details">
            ${t>0?B`<span class="detail">${t} track${1!==t?"s":""}</span>`:""}
            ${t>0&&e>0?B`<span class="sep">·</span>`:""}
            ${e>0?B`<span class="detail">${yt(e)}</span>`:""}
            ${this.albumService?B`
              <span class="sep">·</span>
              <volumio-source-badge .source=${this.albumService}></volumio-source-badge>
            `:""}
          </div>
          ${this.quality&&"unknown"!==this.quality.tier?B`
            <div style="margin-top: 4px">
              <volumio-quality-badge .quality=${this.quality}></volumio-quality-badge>
            </div>
          `:""}
          <div class="album-actions">
            <button class="action-btn primary" @click=${this._playAlbum}>
              <litgui-icon icon="mdi:play"></litgui-icon> Play
            </button>
            <button class="action-btn secondary" @click=${this._addToQueue}>
              <litgui-icon icon="mdi:playlist-plus"></litgui-icon> Add to Queue
            </button>
            <button class="action-btn secondary" @click=${this._onMoreClick}>
              <litgui-icon icon="mdi:dots-horizontal"></litgui-icon>
            </button>
          </div>
        </div>
      </div>

      ${t>0?B`
        <div class="track-list">
          <div class="track-list-header">
            <span>#</span>
            <span>Title</span>
            <span>Artist</span>
            <span class="hdr-album">Album</span>
            <span class="hdr-quality">Quality</span>
            <span class="hdr-duration">Time</span>
            <span></span>
          </div>
          ${this.tracks.map((t,e)=>{const i=xt(t.albumart||this.albumArt,this.volumioUrl,this.configEntryId),s=_t(t);return B`
              <volumio-track-card
                .index=${e+1}
                title="${t.title||t.name||""}"
                artist="${t.artist||this.albumArtist||""}"
                album="${t.album||this.albumTitle||""}"
                .duration=${t.duration||0}
                uri="${t.uri||""}"
                albumart="${i}"
                service="${t.service||this.albumService||""}"
                type="${t.type||"song"}"
                .quality=${s}
                ?is-playing=${this.currentUri&&t.uri===this.currentUri}
                @volumio-track-click=${this._onTrackClick}
              ></volumio-track-card>
            `})}
        </div>
      `:B`
        <div style="text-align: center; padding: 32px; color: var(--secondary-text-color);">
          ${this.emptyText||"No tracks found"}
        </div>
      `}

      ${this._renderStorySection()}
      ${this._renderCreditsSection()}
    `}_renderStorySection(){if(this.storyLoading)return B`
        <div class="section" aria-busy="true" aria-label="Loading album story">
          <div class="section-title">About this album</div>
          <div class="skeleton-bar w-full"></div>
          <div class="skeleton-bar w-90"></div>
          <div class="skeleton-bar w-75"></div>
        </div>
      `;if(!this.story)return"";const t=this.story.split(/\s+/),e=t.length>200&&!this._storyExpanded?t.slice(0,200).join(" ")+"…":this.story;return B`
      <div class="section">
        <div class="section-title">About this album</div>
        <div class="story-text">${e}</div>
        ${t.length>200?B`
            <button class="story-toggle" @click=${this._toggleStory}>
              ${this._storyExpanded?"Show less":"Read more"}
            </button>
          `:""}
      </div>
    `}_renderCreditsSection(){if(this.creditsLoading)return B`
        <div class="section" aria-busy="true" aria-label="Loading album credits">
          <div class="section-title">Credits</div>
          ${Array(5).fill(0).map(()=>B`
            <div class="skeleton-credit-row">
              <div class="skeleton-credit-key"></div>
              <div class="skeleton-credit-values"></div>
            </div>
          `)}
        </div>
      `;if(!this.credits||0===this.credits.length)return"";const t=this._creditsExpanded||this.credits.length<=6?this.credits:this.credits.slice(0,6);return B`
      <div class="section">
        <div class="section-title">Credits</div>
        <div class="credits-list">
          ${t.map(t=>B`
            <div class="credit-row">
              <div class="credit-key">${t.key||""}</div>
              <div class="credit-values">
                ${(t.values||[]).map((e,i)=>B`<span
                  class="credit-name"
                  role="button"
                  tabindex="0"
                  @click=${()=>this._onCreditClick(e)}
                  @keydown=${t=>this._onCreditKeydown(t,e)}
                >${e.name||""}</span>${i<(t.values||[]).length-1?", ":""}`)}
              </div>
            </div>
          `)}
        </div>
        ${this.credits.length>6?B`
            <button class="credits-toggle" @click=${this._toggleCredits}>
              ${this._creditsExpanded?"Show fewer credits":`Show all ${this.credits.length} credits`}
            </button>
          `:""}
      </div>
    `}_toggleStory(){this._storyExpanded=!this._storyExpanded}_toggleCredits(){this._creditsExpanded=!this._creditsExpanded}_onCreditClick(t){const e=t?.name||"";e&&this.dispatchEvent(new CustomEvent("volumio-similar-artist-click",{detail:{artist:e,uri:`globalUriArtist/${e}`,albumart:""},bubbles:!0,composed:!0}))}_onCreditKeydown(t,e){"Enter"!==t.key&&" "!==t.key||(t.preventDefault(),this._onCreditClick(e))}_renderSkeleton(){return B`
      <div aria-busy="true" aria-label="Loading album">
        <div class="skeleton-header">
          <div class="skeleton-art"></div>
          <div class="skeleton-meta">
            <div class="skeleton-bar title"></div>
            <div class="skeleton-bar artist"></div>
            <div class="skeleton-bar detail"></div>
          </div>
        </div>
        <div class="skeleton-tracks">
          ${Array(8).fill(0).map(()=>B`<div class="skeleton-track"></div>`)}
        </div>
      </div>
    `}_playAlbum(){this.dispatchEvent(new CustomEvent("volumio-album-play",{detail:{uri:this.albumUri},bubbles:!0,composed:!0}))}_addToQueue(){this.dispatchEvent(new CustomEvent("volumio-album-add-queue",{detail:{uri:this.albumUri},bubbles:!0,composed:!0}))}_goToArtist(){this.dispatchEvent(new CustomEvent("volumio-navigate",{detail:{view:"artist-detail",artist:this.albumArtist},bubbles:!0,composed:!0}))}_onTrackClick(t){t.stopPropagation(),this.dispatchEvent(new CustomEvent("volumio-track-click",{detail:t.detail,bubbles:!0,composed:!0}))}_onMoreClick(t){t.stopPropagation();const e=t.currentTarget.getBoundingClientRect();this.dispatchEvent(new CustomEvent("volumio-context-menu",{detail:{uri:this.albumUri,title:this.albumTitle,artist:this.albumArtist,albumart:this.albumArt,service:this.albumService,type:"album",x:e.right,y:e.bottom,context:"album"},bubbles:!0,composed:!0}))}_onArtError(t){const e=t.target.parentElement;t.target.remove(),e.innerHTML='<div class="album-art-placeholder"><litgui-icon icon="mdi:album"></litgui-icon></div>'}});customElements.define("volumio-artist-detail",class extends rt{static get properties(){return{artistName:{type:String,attribute:"artist-name"},items:{type:Array},loading:{type:Boolean},volumioUrl:{type:String,attribute:"volumio-url"},configEntryId:{type:String,attribute:"config-entry-id"},bio:{type:String},similarArtists:{type:Array,attribute:!1},bioLoading:{type:Boolean,attribute:"bio-loading"},similarLoading:{type:Boolean,attribute:"similar-loading"},_bioExpanded:{type:Boolean,state:!0}}}static get styles(){return a`
      :host {
        display: block;
        padding: var(--volumio-space-lg, 24px);
      }

      .artist-header {
        margin-bottom: var(--volumio-space-xl, 32px);
      }

      .artist-name {
        font-size: 28px;
        font-weight: 700;
        color: var(--primary-text-color);
        line-height: 1.2;
      }

      .section {
        margin-bottom: var(--volumio-space-xl, 32px);
      }

      .section-title {
        font-size: 18px;
        font-weight: 600;
        color: var(--primary-text-color);
        margin-bottom: var(--volumio-space-md, 16px);
      }

      .albums-grid {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
        gap: var(--volumio-space-md, 16px);
      }

      /* ── Bio ─────────────────────────────── */
      .bio-text {
        font-size: 14px;
        line-height: 1.6;
        color: var(--primary-text-color);
        white-space: pre-wrap;
      }

      .bio-toggle {
        margin-top: var(--volumio-space-sm, 8px);
        background: none;
        border: none;
        padding: 0;
        font-size: 13px;
        font-weight: 500;
        color: var(--primary-color, #03a9f4);
        cursor: pointer;
      }

      .bio-toggle:hover {
        text-decoration: underline;
      }

      /* ── Similar artists ─────────────────── */
      .similar-grid {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(140px, 1fr));
        gap: var(--volumio-space-md, 16px);
      }

      .similar-card {
        cursor: pointer;
        display: flex;
        flex-direction: column;
        align-items: center;
        text-align: center;
        gap: var(--volumio-space-sm, 8px);
        padding: var(--volumio-space-sm, 8px);
        border-radius: 8px;
        transition: background 0.15s;
      }

      .similar-card:hover {
        background: var(--divider-color, rgba(255, 255, 255, 0.06));
      }

      .similar-art {
        width: 100%;
        aspect-ratio: 1;
        border-radius: 50%;
        overflow: hidden;
        background: var(--card-background-color, #2a2a2a);
        display: flex;
        align-items: center;
        justify-content: center;
      }

      .similar-name {
        font-size: 14px;
        font-weight: 500;
        color: var(--primary-text-color);
        line-height: 1.3;
        overflow: hidden;
        text-overflow: ellipsis;
        display: -webkit-box;
        -webkit-line-clamp: 2;
        -webkit-box-orient: vertical;
        width: 100%;
      }

      /* ── Loading skeleton ─────────────────── */
      @keyframes shimmer {
        0% { opacity: 0.3; }
        50% { opacity: 0.15; }
        100% { opacity: 0.3; }
      }

      .skeleton-name {
        width: 40%;
        height: 28px;
        border-radius: 4px;
        background: var(--secondary-text-color, #888);
        animation: shimmer 1.4s ease-in-out infinite;
        margin-bottom: var(--volumio-space-xl, 32px);
      }

      .skeleton-grid {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
        gap: var(--volumio-space-md, 16px);
      }

      .skeleton-card {
        aspect-ratio: 1;
        border-radius: 6px;
        background: var(--secondary-text-color, #888);
        animation: shimmer 1.4s ease-in-out infinite;
      }

      .skeleton-bar {
        height: 14px;
        border-radius: 4px;
        background: var(--secondary-text-color, #888);
        animation: shimmer 1.4s ease-in-out infinite;
        margin-bottom: 8px;
      }

      .skeleton-bar.w-full { width: 100%; }
      .skeleton-bar.w-90 { width: 90%; }
      .skeleton-bar.w-75 { width: 75%; }
      .skeleton-bar.w-60 { width: 60%; }

      .skeleton-similar-grid {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(140px, 1fr));
        gap: var(--volumio-space-md, 16px);
      }

      .skeleton-similar-card {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: var(--volumio-space-sm, 8px);
      }

      .skeleton-similar-art {
        width: 100%;
        aspect-ratio: 1;
        border-radius: 50%;
        background: var(--secondary-text-color, #888);
        animation: shimmer 1.4s ease-in-out infinite;
      }

      .skeleton-similar-name {
        width: 70%;
        height: 14px;
        border-radius: 4px;
        background: var(--secondary-text-color, #888);
        animation: shimmer 1.4s ease-in-out infinite;
      }

      .empty-state {
        text-align: center;
        padding: var(--volumio-space-xl, 32px);
        color: var(--secondary-text-color);
        font-size: 14px;
      }
    `}constructor(){super(),this.artistName="",this.items=[],this.loading=!1,this.volumioUrl="",this.bio=null,this.similarArtists=[],this.bioLoading=!1,this.similarLoading=!1,this._bioExpanded=!1}updated(t){(t.has("artistName")||t.has("bio"))&&(this._bioExpanded=!1)}render(){return this.loading?this._renderSkeleton():B`
      <div class="artist-header">
        <div class="artist-name">${this.artistName||"Unknown Artist"}</div>
      </div>

      <div class="section">
        <div class="section-title">Albums</div>
        ${this.items&&this.items.length>0?B`
            <div class="albums-grid">
              ${this.items.map(t=>{const e=xt(t.albumart,this.volumioUrl,this.configEntryId);return B`
                  <volumio-album-card
                    title="${t.title||t.name||""}"
                    artist="${t.artist||this.artistName||""}"
                    albumart="${e}"
                    uri="${t.uri||""}"
                    type="album"
                    service="${t.service||""}"
                    @volumio-card-click=${this._onCardClick}
                    @volumio-card-play=${this._onCardPlay}
                  ></volumio-album-card>
                `})}
            </div>
          `:B`<div class="empty-state">No albums found</div>`}
      </div>

      ${this._renderBioSection()}
      ${this._renderSimilarSection()}
    `}_renderBioSection(){if(this.bioLoading)return B`
        <div class="section" aria-busy="true" aria-label="Loading artist bio">
          <div class="section-title">About</div>
          <div class="skeleton-bar w-full"></div>
          <div class="skeleton-bar w-90"></div>
          <div class="skeleton-bar w-75"></div>
        </div>
      `;if(!this.bio)return"";const t=this.bio.split(/\s+/),e=t.length>200&&!this._bioExpanded?t.slice(0,200).join(" ")+"…":this.bio;return B`
      <div class="section">
        <div class="section-title">About</div>
        <div class="bio-text">${e}</div>
        ${t.length>200?B`
            <button class="bio-toggle" @click=${this._toggleBio}>
              ${this._bioExpanded?"Show less":"Read more"}
            </button>
          `:""}
      </div>
    `}_renderSimilarSection(){return this.similarLoading?B`
        <div class="section" aria-busy="true" aria-label="Loading similar artists">
          <div class="section-title">Similar Artists</div>
          <div class="skeleton-similar-grid">
            ${Array(6).fill(0).map(()=>B`
              <div class="skeleton-similar-card">
                <div class="skeleton-similar-art"></div>
                <div class="skeleton-similar-name"></div>
              </div>
            `)}
          </div>
        </div>
      `:this.similarArtists&&0!==this.similarArtists.length?B`
      <div class="section">
        <div class="section-title">Similar Artists</div>
        <div class="similar-grid">
          ${this.similarArtists.map(t=>{const e=xt(t.albumart,this.volumioUrl,this.configEntryId);return B`
              <div
                class="similar-card"
                role="button"
                tabindex="0"
                @click=${()=>this._onSimilarClick(t)}
                @keydown=${e=>this._onSimilarKeydown(e,t)}
              >
                <div class="similar-art">
                  <litgui-art
                    src="${e}"
                    icon="mdi:account-music"
                    alt="${t.artist||""}"
                  ></litgui-art>
                </div>
                <div class="similar-name">${t.artist||"Unknown"}</div>
              </div>
            `})}
        </div>
      </div>
    `:""}_renderSkeleton(){return B`
      <div aria-busy="true" aria-label="Loading artist">
        <div class="skeleton-name"></div>
        <div class="skeleton-grid">
          ${Array(6).fill(0).map(()=>B`<div class="skeleton-card"></div>`)}
        </div>
      </div>
    `}_toggleBio(){this._bioExpanded=!this._bioExpanded}_onSimilarClick(t){this.dispatchEvent(new CustomEvent("volumio-similar-artist-click",{detail:{artist:t.artist||"",uri:t.uri||"",albumart:t.albumart||""},bubbles:!0,composed:!0}))}_onSimilarKeydown(t,e){"Enter"!==t.key&&" "!==t.key||(t.preventDefault(),this._onSimilarClick(e))}_onCardClick(t){t.stopPropagation(),this.dispatchEvent(new CustomEvent("volumio-card-click",{detail:t.detail,bubbles:!0,composed:!0}))}_onCardPlay(t){t.stopPropagation(),this.dispatchEvent(new CustomEvent("volumio-card-play",{detail:t.detail,bubbles:!0,composed:!0}))}});customElements.define("volumio-search-results",class extends rt{static get properties(){return{results:{type:Object},loading:{type:Boolean},query:{type:String},volumioUrl:{type:String,attribute:"volumio-url"},configEntryId:{type:String,attribute:"config-entry-id"},currentUri:{type:String,attribute:"current-uri"},_expandedSections:{type:Object,state:!0}}}static get styles(){return a`
      :host {
        display: block;
        padding: var(--volumio-space-lg, 24px);
      }

      .results-header {
        font-size: 14px;
        color: var(--secondary-text-color);
        margin-bottom: var(--volumio-space-lg, 24px);
      }

      .results-header strong {
        color: var(--primary-text-color);
      }

      /* ── Source group ─────────────────────── */
      .source-group {
        margin-bottom: var(--volumio-space-xl, 32px);
      }

      .source-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        margin-bottom: var(--volumio-space-sm, 8px);
        cursor: pointer;
      }

      .source-title {
        font-size: 18px;
        font-weight: 600;
        color: var(--primary-text-color);
      }

      .source-count {
        font-size: 12px;
        color: var(--secondary-text-color);
        padding: 2px 8px;
        border-radius: 10px;
        background: var(--divider-color, rgba(255, 255, 255, 0.08));
      }

      .collapse-icon {
        --mdc-icon-size: 20px;
        color: var(--secondary-text-color);
        transition: transform 0.2s;
      }

      .collapse-icon.collapsed {
        transform: rotate(-90deg);
      }

      /* ── Type subsection ──────────────────── */
      .type-section {
        margin-bottom: var(--volumio-space-md, 16px);
      }

      .type-title {
        font-size: 14px;
        font-weight: 600;
        color: var(--secondary-text-color);
        text-transform: uppercase;
        letter-spacing: 0.5px;
        margin-bottom: var(--volumio-space-sm, 8px);
      }

      .items-grid {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(160px, 1fr));
        gap: var(--volumio-space-sm, 8px);
      }

      .items-list {
        border: 1px solid var(--divider-color, rgba(255, 255, 255, 0.06));
        border-radius: 8px;
        overflow: hidden;
      }

      .artist-link {
        display: inline-flex;
        align-items: center;
        gap: 8px;
        padding: 8px 16px;
        border-radius: 20px;
        background: var(--card-background-color, #1e1e1e);
        border: 1px solid var(--divider-color, rgba(255, 255, 255, 0.08));
        color: var(--primary-text-color);
        font-size: 14px;
        cursor: pointer;
        transition: background 0.15s;
        margin: 0 8px 8px 0;
      }

      .artist-link:hover {
        background: var(--divider-color, rgba(255, 255, 255, 0.08));
      }

      .artist-link litgui-icon {
        --mdc-icon-size: 18px;
        color: var(--secondary-text-color);
      }

      .show-all-btn {
        border: none;
        background: none;
        color: var(--primary-color, #03a9f4);
        font-size: 13px;
        cursor: pointer;
        padding: 4px 0;
        margin-top: var(--volumio-space-xs, 4px);
      }

      .show-all-btn:hover {
        text-decoration: underline;
      }

      /* ── Loading / empty ──────────────────── */
      @keyframes shimmer {
        0% { opacity: 0.3; }
        50% { opacity: 0.15; }
        100% { opacity: 0.3; }
      }

      .skeleton-results {
        display: flex;
        flex-direction: column;
        gap: var(--volumio-space-lg, 24px);
      }

      .skeleton-section-title {
        width: 30%;
        height: 18px;
        border-radius: 4px;
        background: var(--secondary-text-color, #888);
        animation: shimmer 1.4s ease-in-out infinite;
      }

      .skeleton-grid {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(160px, 1fr));
        gap: var(--volumio-space-sm, 8px);
      }

      .skeleton-card {
        aspect-ratio: 1;
        border-radius: 6px;
        background: var(--secondary-text-color, #888);
        animation: shimmer 1.4s ease-in-out infinite;
      }

      .skeleton-row {
        height: 48px;
        border-radius: 4px;
        background: var(--secondary-text-color, #888);
        animation: shimmer 1.4s ease-in-out infinite;
        margin-bottom: 4px;
      }

      .empty-state {
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        padding: var(--volumio-space-xxl, 48px);
        text-align: center;
        gap: var(--volumio-space-md, 16px);
      }

      .empty-state litgui-icon {
        --mdc-icon-size: 48px;
        color: var(--secondary-text-color);
        opacity: 0.3;
      }

      .empty-state .message {
        font-size: 16px;
        color: var(--secondary-text-color);
      }
    `}constructor(){super(),this.results=null,this.loading=!1,this.query="",this.volumioUrl="",this.currentUri="",this._expandedSections={}}render(){if(this.loading)return this._renderSkeleton();const t=this._parseResults();if(!t||0===t.length)return this.query?B`
        <div class="empty-state">
          <litgui-icon icon="mdi:magnify-close"></litgui-icon>
          <div class="message">No results found for "${this.query}"</div>
        </div>
      `:B``;const e=t.reduce((t,e)=>t+e.sections.reduce((t,e)=>t+e.items.length,0),0);return B`
      <div class="results-header">
        Found <strong>${e}</strong> result${1!==e?"s":""} for "<strong>${this.query}</strong>"
      </div>

      ${t.map(t=>this._renderSourceGroup(t))}
    `}_parseResults(){if(!this.results)return[];const t=this.results.navigation||this.results,e=t?.lists||[];if(0===e.length)return[];const i=new Map;for(const t of e){if(!t.items||0===t.items.length)continue;const{source:e,type:s}=this._parseListTitle(t.title||"");i.has(e)||i.set(e,new Map);const o=i.get(e);o.has(s)||o.set(s,[]),o.get(s).push(...t.items)}const s=[];for(const[t,e]of i){const i=[];for(const[t,s]of e)i.push({type:t,items:s});s.push({source:t,sections:i})}return s}_parseListTitle(t){if(!t)return{source:"Other",type:"Results"};const e=["QOBUZ","TIDAL","SPOTIFY","YOUTUBE","PANDORA"];for(const i of e)if(t.startsWith(i+" ")){const e=t.substring(i.length+1).trim();return{source:this._capitalizeSource(i),type:e||"Results"}}const i=t.match(/^Found\s+\d+\s+(\w+)/i);if(i){let t=i[1];return t.endsWith("s")||(t+="s"),{source:"Local",type:t}}return{source:"Other",type:t}}_capitalizeSource(t){return t.charAt(0).toUpperCase()+t.slice(1).toLowerCase()}_renderSourceGroup(t){const e=t.source,i=t.sections.reduce((t,e)=>t+e.items.length,0),s=!1===this._expandedSections[e];return B`
      <div class="source-group">
        <div class="source-header" @click=${()=>this._toggleSection(e)}>
          <div style="display: flex; align-items: center; gap: 8px;">
            <span class="source-title">${t.source}</span>
            <span class="source-count">${i}</span>
          </div>
          <litgui-icon
            class="collapse-icon ${s?"collapsed":""}"
            icon="mdi:chevron-down"
          ></litgui-icon>
        </div>
        ${s?"":t.sections.map(t=>this._renderTypeSection(t,e))}
      </div>
    `}_renderTypeSection(t,e){const i=`${e}:${t.type}`,s=!0===this._expandedSections[i],o=t.type.toLowerCase(),a=o.includes("album"),r=o.includes("track")||o.includes("song"),n=o.includes("artist");let l;l=a?4:r||n?3:4;const c=s?t.items:t.items.slice(0,l),d=t.items.length>l&&!s;return B`
      <div class="type-section">
        <div class="type-title">${t.type}</div>

        ${n?this._renderArtistItems(c):r?this._renderTrackItems(c):this._renderGridItems(c,a?"album":null)}

        ${d?B`
          <button class="show-all-btn" @click=${()=>this._expandSection(i)}>
            Show all ${t.items.length} →
          </button>
        `:""}
      </div>
    `}_renderGridItems(t,e){return B`
      <div class="items-grid">
        ${t.map(t=>{const i=xt(t.albumart,this.volumioUrl,this.configEntryId);return B`
            <volumio-album-card
              title="${t.title||t.name||""}"
              artist="${t.artist||""}"
              albumart="${i}"
              uri="${t.uri||""}"
              type="${e||t.type||"album"}"
              service="${t.service||""}"
              @volumio-card-click=${this._onCardClick}
              @volumio-card-play=${this._onCardPlay}
            ></volumio-album-card>
          `})}
      </div>
    `}_renderTrackItems(t){return B`
      <div class="items-list">
        ${t.map((t,e)=>{const i=xt(t.albumart,this.volumioUrl,this.configEntryId);return B`
            <volumio-track-card
              .index=${e+1}
              title="${t.title||t.name||""}"
              artist="${t.artist||""}"
              album="${t.album||""}"
              .duration=${t.duration||0}
              uri="${t.uri||""}"
              albumart="${i}"
              service="${t.service||""}"
              type="${t.type||"song"}"
              ?is-playing=${this.currentUri&&t.uri===this.currentUri}
              @volumio-track-click=${this._onTrackClick}
            ></volumio-track-card>
          `})}
      </div>
    `}_renderArtistItems(t){return B`
      <div style="display: flex; flex-wrap: wrap;">
        ${t.map(t=>B`
          <span
            class="artist-link"
            @click=${()=>this._onArtistClick(t)}
          >
            <litgui-icon icon="mdi:account-music"></litgui-icon>
            ${t.title||t.name||"Unknown"}
          </span>
        `)}
      </div>
    `}_renderSkeleton(){return B`
      <div class="skeleton-results" aria-busy="true" aria-label="Searching">
        <div class="skeleton-section-title"></div>
        <div class="skeleton-grid">
          ${Array(4).fill(0).map(()=>B`<div class="skeleton-card"></div>`)}
        </div>
        <div class="skeleton-section-title"></div>
        ${Array(3).fill(0).map(()=>B`<div class="skeleton-row"></div>`)}
      </div>
    `}_toggleSection(t){this._expandedSections={...this._expandedSections,[t]:!1===this._expandedSections[t]&&void 0}}_expandSection(t){this._expandedSections={...this._expandedSections,[t]:!0}}_onCardClick(t){t.stopPropagation(),this.dispatchEvent(new CustomEvent("volumio-card-click",{detail:t.detail,bubbles:!0,composed:!0}))}_onCardPlay(t){t.stopPropagation(),this.dispatchEvent(new CustomEvent("volumio-card-play",{detail:t.detail,bubbles:!0,composed:!0}))}_onTrackClick(t){t.stopPropagation(),this.dispatchEvent(new CustomEvent("volumio-track-click",{detail:t.detail,bubbles:!0,composed:!0}))}_onArtistClick(t){this.dispatchEvent(new CustomEvent("volumio-card-click",{detail:{uri:t.uri||"",title:t.title||t.name||"",artist:t.title||t.name||"",albumart:t.albumart||"",type:"artist",service:t.service||""},bubbles:!0,composed:!0}))}});customElements.define("volumio-breadcrumb-bar",class extends rt{static get properties(){return{trail:{type:Array}}}static get styles(){return a`
      :host {
        display: block;
      }

      .breadcrumb {
        display: flex;
        align-items: center;
        height: var(--volumio-breadcrumb-height, 32px);
        padding: 0 var(--volumio-space-md, 16px);
        background: var(--card-background-color, #1e1e1e);
        border-bottom: 1px solid var(--divider-color, rgba(255, 255, 255, 0.06));
        font-size: 13px;
        color: var(--secondary-text-color);
        gap: 2px;
        overflow: hidden;
      }

      .segment {
        cursor: pointer;
        color: var(--secondary-text-color);
        white-space: nowrap;
        padding: 2px 4px;
        border-radius: 4px;
        transition: color 0.15s, background 0.15s;
      }

      .segment:hover {
        color: var(--primary-text-color);
        background: var(--divider-color, rgba(255, 255, 255, 0.06));
      }

      .segment.current {
        color: var(--primary-text-color);
        font-weight: 600;
        cursor: default;
      }

      .segment.current:hover {
        background: none;
      }

      .sep {
        color: var(--secondary-text-color);
        opacity: 0.4;
        flex-shrink: 0;
        display: flex;
        align-items: center;
      }

      .sep litgui-icon {
        --mdc-icon-size: 14px;
      }

      .ellipsis {
        color: var(--secondary-text-color);
        opacity: 0.5;
        padding: 0 2px;
      }
    `}constructor(){super(),this.trail=[]}render(){if(!this.trail||0===this.trail.length)return B``;const t=this._getDisplaySegments();return B`
      <div class="breadcrumb">
        ${t.map((e,i)=>{const s=i===t.length-1;return B`
            ${i>0?B`<span class="sep"><litgui-icon icon="mdi:chevron-right"></litgui-icon></span>`:""}
            ${e.ellipsis?B`<span class="ellipsis">...</span>`:B`
                <span
                  class="segment ${s?"current":""}"
                  @click=${()=>!s&&this._onClick(e.index)}
                  title="${e.title}"
                >${e.title}</span>
              `}
          `})}
      </div>
    `}_getDisplaySegments(){const t=this.trail;return t.length<=5?t.map((t,e)=>({...t,index:e})):[{...t[0],index:0},{ellipsis:!0},...t.slice(-3).map((e,i)=>({...e,index:t.length-3+i}))]}_onClick(t){const e=this.trail[t];e&&this.dispatchEvent(new CustomEvent("volumio-breadcrumb-click",{detail:{index:t,uri:e.uri,title:e.title},bubbles:!0,composed:!0}))}});customElements.define("volumio-context-menu",class extends rt{static get properties(){return{open:{type:Boolean,reflect:!0},x:{type:Number},y:{type:Number},items:{type:Array},submenuItems:{type:Array},_showSubmenu:{type:Boolean,state:!0},_posStyle:{type:String,state:!0}}}static get styles(){return a`
      :host {
        position: fixed;
        top: 0;
        left: 0;
        width: 100vw;
        height: 100vh;
        z-index: 9999;
        pointer-events: none;
        display: none;
      }

      :host([open]) {
        display: block;
        pointer-events: auto;
      }

      .backdrop {
        position: absolute;
        inset: 0;
      }

      .menu {
        position: absolute;
        width: 240px;
        background: var(--card-background-color, #2a2a2a);
        border: 1px solid var(--divider-color, rgba(255, 255, 255, 0.12));
        border-radius: 8px;
        box-shadow: 0 8px 32px rgba(0, 0, 0, 0.5);
        padding: 4px 0;
        opacity: 0;
        transform: scale(0.95);
        transition: opacity 100ms ease-out, transform 100ms ease-out;
        overflow: hidden;
        max-height: 80vh;
        overflow-y: auto;
      }

      :host([open]) .menu {
        opacity: 1;
        transform: scale(1);
      }

      .menu-item {
        display: flex;
        align-items: center;
        gap: 10px;
        padding: 10px 16px;
        cursor: pointer;
        font-size: 14px;
        color: var(--primary-text-color);
        transition: background 0.1s;
        user-select: none;
      }

      .menu-item:hover {
        background: var(--divider-color, rgba(255, 255, 255, 0.08));
      }

      .menu-item.disabled {
        opacity: 0.4;
        pointer-events: none;
      }

      .menu-item litgui-icon {
        --mdc-icon-size: 18px;
        color: var(--secondary-text-color);
        flex-shrink: 0;
      }

      .menu-item .label {
        flex: 1;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }

      .menu-item .arrow {
        --mdc-icon-size: 14px;
        color: var(--secondary-text-color);
      }

      .separator {
        height: 1px;
        background: var(--divider-color, rgba(255, 255, 255, 0.08));
        margin: 4px 0;
      }

      /* ── Submenu ──────────────────────────── */
      .submenu-header {
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 8px 16px;
        font-size: 13px;
        font-weight: 600;
        color: var(--secondary-text-color);
        border-bottom: 1px solid var(--divider-color, rgba(255, 255, 255, 0.08));
      }

      .submenu-header litgui-icon {
        --mdc-icon-size: 16px;
        cursor: pointer;
      }

      .submenu-header litgui-icon:hover {
        color: var(--primary-text-color);
      }

      .submenu-item {
        display: flex;
        align-items: center;
        gap: 10px;
        padding: 8px 16px;
        cursor: pointer;
        font-size: 13px;
        color: var(--primary-text-color);
        transition: background 0.1s;
      }

      .submenu-item:hover {
        background: var(--divider-color, rgba(255, 255, 255, 0.08));
      }

      .submenu-item litgui-icon {
        --mdc-icon-size: 16px;
        color: var(--secondary-text-color);
      }

      .submenu-item.create-new {
        color: var(--primary-color, #03a9f4);
        border-top: 1px solid var(--divider-color, rgba(255, 255, 255, 0.08));
        margin-top: 4px;
      }
    `}constructor(){super(),this.open=!1,this.x=0,this.y=0,this.items=[],this.submenuItems=[],this._showSubmenu=!1,this._posStyle="",this._onKeyDown=this._onKeyDown.bind(this)}updated(t){t.has("open")&&(this.open?(this._showSubmenu=!1,this._computePosition(),document.addEventListener("keydown",this._onKeyDown)):document.removeEventListener("keydown",this._onKeyDown)),(t.has("x")||t.has("y"))&&this.open&&this._computePosition()}disconnectedCallback(){super.disconnectedCallback(),document.removeEventListener("keydown",this._onKeyDown)}_computePosition(){const t=Math.min(40*(this.items?.length||0)+20,.8*window.innerHeight);let e=this.x,i=this.y;e+240>window.innerWidth-8&&(e=window.innerWidth-240-8),e<8&&(e=8),i+t>window.innerHeight-8&&(i=window.innerHeight-t-8),i<8&&(i=8),this._posStyle=`left:${e}px;top:${i}px`}render(){return B`
      <div class="backdrop" @click=${this._close} @contextmenu=${this._preventAndClose}></div>
      <div class="menu" style="${this._posStyle}">
        ${this._showSubmenu?this._renderSubmenu():this._renderMainMenu()}
      </div>
    `}_renderMainMenu(){return(this.items||[]).map(t=>t.separator?B`<div class="separator"></div>`:B`
        <div
          class="menu-item ${t.disabled?"disabled":""}"
          @click=${()=>this._onAction(t)}
        >
          <litgui-icon icon="${t.icon}"></litgui-icon>
          <span class="label">${t.label}</span>
          ${t.submenu?B`<litgui-icon class="arrow" icon="mdi:chevron-right"></litgui-icon>`:""}
        </div>
      `)}_renderSubmenu(){return B`
      <div class="submenu-header">
        <litgui-icon icon="mdi:arrow-left" @click=${()=>{this._showSubmenu=!1}}></litgui-icon>
        Add to Playlist
      </div>
      ${(this.submenuItems||[]).map(t=>B`
        <div class="submenu-item" @click=${()=>this._onSubmenuAction(t.key)}>
          <litgui-icon icon="mdi:playlist-music"></litgui-icon>
          <span class="label">${t.label}</span>
        </div>
      `)}
      <div class="submenu-item create-new" @click=${()=>this._onSubmenuAction("__new__")}>
        <litgui-icon icon="mdi:plus"></litgui-icon>
        <span class="label">New Playlist</span>
      </div>
    `}_onAction(t){t.disabled||(t.submenu?this._showSubmenu=!0:(this.dispatchEvent(new CustomEvent("volumio-context-action",{detail:{action:t.key},bubbles:!0,composed:!0})),this._close()))}_onSubmenuAction(t){this.dispatchEvent(new CustomEvent("volumio-context-action",{detail:{action:"add_to_playlist",playlist:t},bubbles:!0,composed:!0})),this._close()}_close(){this.open=!1,this.dispatchEvent(new CustomEvent("volumio-context-close",{bubbles:!0,composed:!0}))}_preventAndClose(t){t.preventDefault(),this._close()}_onKeyDown(t){"Escape"===t.key&&this._close()}});customElements.define("volumio-toast-notification",class extends rt{static get properties(){return{message:{type:String},open:{type:Boolean,reflect:!0},undoAction:{type:String,attribute:"undo-action"},action:{type:String},stay:{type:Boolean}}}static get styles(){return a`
      :host {
        position: fixed;
        bottom: 80px;  /* above player bar */
        left: 50%;
        transform: translateX(-50%);
        z-index: 9000;
        pointer-events: none;
        display: block;
      }

      .toast {
        max-width: 320px;
        min-width: 200px;
        padding: 10px 16px;
        background: rgba(30, 30, 30, 0.95);
        border: 1px solid var(--divider-color, rgba(255, 255, 255, 0.12));
        border-radius: 8px;
        box-shadow: 0 4px 16px rgba(0, 0, 0, 0.4);
        display: flex;
        align-items: center;
        gap: 12px;
        pointer-events: none; /* faded out it is still there, over the phone's More menu */
        opacity: 0;
        transform: translateY(20px);
        transition: opacity 200ms ease-out, transform 200ms ease-out;
      }

      :host([open]) .toast {
        pointer-events: auto;
        opacity: 1;
        transform: translateY(0);
      }

      .toast-message {
        flex: 1;
        font-size: 13px;
        color: #eee;
        line-height: 1.3;
      }

      .toast-undo {
        font-size: 13px;
        font-weight: 600;
        color: var(--primary-color, #03a9f4);
        cursor: pointer;
        white-space: nowrap;
        padding: 2px 4px;
        border-radius: 4px;
        transition: background 0.1s;
      }

      button.toast-undo {
        font-family: inherit;
        background: none;
        border: 0;
      }

      .toast-undo:hover {
        background: rgba(255, 255, 255, 0.08);
      }
    `}constructor(){super(),this.message="",this.open=!1,this.undoAction=null,this.action="",this.stay=!1,this._timer=null}updated(t){t.has("open")&&this.open&&!this.stay&&this._startDismissTimer()}_startDismissTimer(){this._timer&&clearTimeout(this._timer),this._timer=setTimeout(()=>{this._dismiss()},3e3)}render(){return B`
      <div class="toast">
        <span class="toast-message" role=${this.stay?"status":j}>${this.message}</span>
        ${this.undoAction?B`<span class="toast-undo" @click=${this._onUndo}>Undo</span>`:""}
        ${this.action?B`<button class="toast-undo" @click=${()=>this.dispatchEvent(new CustomEvent("volumio-toast-action"))}>${this.action}</button>`:""}
      </div>
    `}_onUndo(){this._timer&&(clearTimeout(this._timer),this._timer=null),this.dispatchEvent(new CustomEvent("volumio-toast-undo",{detail:{action:this.undoAction},bubbles:!0,composed:!0})),this._dismiss()}_dismiss(){this._timer&&(clearTimeout(this._timer),this._timer=null),this.open=!1,this.dispatchEvent(new CustomEvent("volumio-toast-dismiss",{bubbles:!0,composed:!0}))}show(t,e=null){this.message=t,this.undoAction=e,this.open=!0}});const{I:_o}=st,bo=t=>t,yo=()=>document.createComment(""),fo=(t,e,i)=>{const s=t._$AA.parentNode,o=void 0===e?t._$AB:e._$AA;if(void 0===i){const e=s.insertBefore(yo(),o),a=s.insertBefore(yo(),o);i=new _o(e,a,t,t.options)}else{const e=i._$AB.nextSibling,a=i._$AM,r=a!==t;if(r){let e;i._$AQ?.(t),i._$AM=t,void 0!==i._$AP&&(e=t._$AU)!==a._$AU&&i._$AP(e)}if(e!==o||r){let t=i._$AA;for(;t!==e;){const e=bo(t).nextSibling;bo(s).insertBefore(t,o),t=e}}}return i},wo=(t,e,i=t)=>(t._$AI(e,i),t),xo={},ko=(t,e=xo)=>t._$AH=e,$o=t=>{t._$AR(),t._$AA.remove()},So=us(class extends hs{constructor(t){if(super(t),t.type!==cs&&t.type!==ns&&t.type!==ds)throw Error("The `live` directive is not allowed on child or event bindings");if(!(t=>void 0===t.strings)(t))throw Error("`live` bindings can only contain a single expression")}render(t){return t}update(t,[e]){if(e===N||e===j)return e;const i=t.element,s=t.name;if(t.type===cs){if(e===i[s])return N}else if(t.type===ds){if(!!e===i.hasAttribute(s))return N}else if(t.type===ns&&i.getAttribute(s)===e+"")return N;return ko(t),e}});customElements.get("litgui-ai-sheet")||customElements.define("litgui-ai-sheet",class extends rt{static get properties(){return{open:{type:Boolean,reflect:!0},mode:{type:String},adapter:{attribute:!1},track:{attribute:!1},card:{attribute:!1},here:{type:Boolean},needsLink:{attribute:!1},keep:{attribute:!1},_prompt:{state:!0},_count:{state:!0},_menu:{state:!0},_tick:{state:!0}}}constructor(){super(),this.open=!1,this.mode="volumio",this.adapter=null,this.track=null,this.card=null,this.here=!1,this.needsLink=null,this._prompt="",this._count=25,this._menu=!1,this._tick=0,this.keep={}}get _session(){return this.keep.session||null}set _session(t){this.keep.session=t}willUpdate(t){t.has("keep")&&(this.keep.sheet=this)}updated(t){t.has("track")&&this._session&&this._session.trackChanged(this.track),t.get("here")&&!this.here&&this.card?.allow&&this._session?.switchedOff(),(t.has("open")||t.has("mode")||t.has("here")||t.has("needsLink")&&!this.needsLink!=!t.get("needsLink"))&&(this.open&&this._full&&this.adapter&&"function"==typeof this.adapter.aiRequest?this._makeSession().open():this._session&&this._session.close())}_makeSession(){if(!this._session){const{keep:t}=this,e=(e,i)=>t.sheet?._tell(e,i);t.session=new fi({request:t=>this.adapter.aiRequest(t),onChange:()=>{t.sheet&&t.sheet._tick++},onPlaced:(t,i,s)=>e("litgui-ai-placed",{added:t,count:i,at:s}),onMissed:t=>e("litgui-ai-missed",{message:t}),onRadio:(t,i,s)=>e("litgui-ai-radio",{phase:t,message:i,...s}),track:this.track,inApp:"app"===this.mode,atHome:"volumio"===this.mode}),this._session.closed=!this.open}return this._session}startRadio(t){return this._makeSession().startRadio(t)}cancelRadio(){return this._session?.cancelRadio()}disconnectedCallback(){super.disconnectedCallback(),this.keep.sheet===this&&(this.keep.sheet=null,this._session?.close())}get _full(){return"cloud"===this.mode||"volumio"===this.mode&&this.here||"app"===this.mode&&!this.needsLink}_close(){this._menu=!1,this._session&&(this._session.notice=""),this.dispatchEvent(new CustomEvent("litgui-ai-close",{bubbles:!0,composed:!0}))}_tell(t,e){this._menu=!1,this.dispatchEvent(new CustomEvent(t,{detail:e,bubbles:!0,composed:!0}))}render(){return this.open?B`
      <div class="scrim" @click=${this._close}></div>
      <section class="sheet" role="dialog" aria-label="AI playlists">
        <header>
          <span class="title"><litgui-icon icon="mdi:creation"></litgui-icon> AI playlists</span>
          ${this._full&&"volumio"!==this.mode&&this._session&&!["loading","unavailable","disclosure"].includes(this._session.view)?B`
            <button class="icon" title="More" @click=${()=>{this._menu=!this._menu}}>
              <litgui-icon icon="mdi:dots-vertical"></litgui-icon>
            </button>`:""}
          <button class="icon" title="Close" @click=${this._close}><litgui-icon icon="mdi:close"></litgui-icon></button>
        </header>
        ${this._menu?this._renderMenu():""}
        <div class="body">${this._full?this._renderCloud():this.needsLink?this._renderNeedsLink():this._renderLocalCard()}</div>
      </section>
    `:B``}_renderLocalCard(){const{allow:t}=this.card||{},e=this._session?.notice;return B`
      ${e?B`<p class="card" role="status">${e}</p>`:""}
      <p class="card" role="status">${this.card?.text||""}</p>
      ${this._renderWay(this.card)}
      ${t?B`<p class="hint">${t.text}</p>${this._renderWay(t,"second")}`:""}
    `}_renderWay({href:t,label:e}={},i="primary"){return t?B`<div class="actions"><a class=${i} href=${t} target="_blank" rel="noopener noreferrer">${e}</a></div>`:""}_renderNeedsLink(){const{text:t,button:e}=this.needsLink;return B`
      <p class="card">${t}</p>
      ${this._renderLinkButton(e)}
    `}_renderLinkButton(t){return B`<div class="actions"><button class="primary" @click=${()=>{this._close(),this._tell("litgui-app-link")}}>${t}</button></div>`}_renderMenu(){const t=this._session,e=t=>()=>{this._menu=!1,t()};return B`
      <div class="menu">
        <button @click=${e(()=>t.clearHistory())}>Clear AI history</button>
        <button @click=${e(()=>t.withdraw(!1))}>Stop using AI on this player</button>
        <button @click=${e(()=>t.withdraw(!0))}>…and clear AI history</button>
      </div>
    `}_renderCloud(){const t=this._session;return t?B`<p class="msg" role="status">${"loading"===t.view?"Loading…":t.message}</p>${t.linkEnded?this._renderLinkButton("Re-link"):""}${e=t.message,e.startsWith(pi)?this._renderWay(this.card,"second"):""}${this._renderView(t)}`:B``;var e}_renderView(t){switch(t.view){case"loading":case"unavailable":return"";case"checking":return B`<div class="spinner"></div>`;case"disclosure":return B`
          ${e="app"===this.mode?Te(this.adapter.aiSite,!0):Te(function(t=globalThis.document){const e=t&&"function"==typeof t.querySelector?t.querySelector('meta[name="litgui-site"]'):null,i=e&&"string"==typeof e.content?e.content:"";return Ce.test(i)?i:""}()),B`
    <div class="disclosure">
      ${Ae.paragraphs.map(t=>B`<p>${t}</p>`)}
      ${e?B`<p><a href="${e}" target="_blank" rel="noopener noreferrer">${Ae.linkText}</a></p>`:""}
    </div>
  `}
          ${Ui(t.status)?B`<p class="hint">Sources in use: ${Ui(t.status)}. You can change them in Settings, under AI playlists.</p>`:""}
          <div class="actions">
            <button class="primary" ?disabled=${t.busy} @click=${()=>t.accept()}>Continue</button>
            <button ?disabled=${t.busy} @click=${this._close}>Not now</button>
          </div>`;case"progress":return B`
          <div class="spinner"></div>
          ${t.radio?.placing?"":B`<div class="actions"><button @click=${()=>t.cancel()}>Cancel</button></div>`}`;case"ready":{const e=t.status.job.ready;return B`
          <div class="ready">
            <p class="count">${e.count?`${e.count} tracks ready`:ze}</p>
            <div class="actions">
              <button class="primary" ?disabled=${t.busy} @click=${()=>t.place("append")}>Add to queue</button>
              ${t.canReplace?B`<button aria-describedby="replace-hint" ?disabled=${t.busy} @click=${()=>t.place("replace")}>Clear and add</button>`:""}
              ${""}
              <button ?disabled=${t.busy} @click=${()=>t.place("discard")}>Discard</button>
            </div>
            ${t.canReplace?B`<p class="hint" id="replace-hint">${Re}</p>`:""}
          </div>`}default:return this._renderForm(t)}var e}_renderForm(t){const e=this.track,i=!(!e||!e.title),s=t.status&&t.status.radio&&t.status.radio.current,o=!(!i||!s||s.position!==e.position||s.seed),a=t.seedOffered(e);return B`
      <textarea
        placeholder="chill jazz for a dinner party"
        .value=${this._prompt}
        @input=${t=>{const e=function(t){const e=Array.from(String(t));return e.length>200?e.slice(0,200).join(""):String(t)}(t.target.value);e!==t.target.value&&(t.target.value=e),this._prompt=e}}
      ></textarea>
      <label class="seed">
        <input type="checkbox" ?disabled=${t.busy||!t.seed&&!t.seedPending&&!a} .checked=${So(!(!t.seed&&!t.seedPending))} @change=${i=>{i.target.checked?t.confirmSeed({...e}):t.clearSeed()}} />
        Use current track as a starting point
      </label>
      ${o?B`<p class="track">${vi("seed_unavailable")}</p>`:""}
      ${t.seed?B`<p class="track">${t.seed.title}${t.seed.artist?B` · ${t.seed.artist}`:""}${t.seed.album?B` · ${t.seed.album}`:""}</p>`:""}
      <div class="lengths" role="radiogroup" aria-label="Length">
        ${Se.map(t=>B`<button role="radio" aria-checked=${t===this._count} class=${t===this._count?"on":""} @click=${()=>{this._count=t}}>${t}</button>`)}
      </div>
      <div class="actions">
        <button class="primary" ?disabled=${t.busy||!!t.seedPending||!this._prompt.trim()} @click=${()=>t.build({prompt:this._prompt,count:this._count,useSeed:!!t.seed})}>Build</button>
      </div>
    `}static get styles(){return a`
      /* Above the player bar (100), the top bar (110) and the queue/browse flyout scrim and panel
         (190/200), so its body is never painted under the bar; below the toast (9000) and context
         menu (9999), which must stay readable over it. The now-playing lightbox (1000) can't be open
         at the same time: each covers the viewport with a scrim that closes it on click. */
      :host { position: fixed; inset: 0; z-index: 300; pointer-events: none; }
      :host([open]) { pointer-events: auto; }
      .scrim { position: absolute; inset: 0; background: rgba(0, 0, 0, 0.5); }
      .sheet {
        position: absolute; right: 0; bottom: 0; left: 0; margin: 0 auto; max-width: 520px; max-height: 85vh;
        overflow: auto; background: var(--card-background-color, #1c1c1e); color: var(--primary-text-color, #fff);
        border-radius: 16px 16px 0 0; box-shadow: 0 -4px 24px rgba(0, 0, 0, 0.4);
        /* the LAN and cloud shells set viewport-fit=cover: keep the last actions clear of the iOS
           home indicator (0 elsewhere) */
        padding-bottom: env(safe-area-inset-bottom, 0px);
      }
      header { display: flex; align-items: center; gap: 8px; padding: 12px 16px; border-bottom: 1px solid var(--divider-color, rgba(255, 255, 255, 0.08)); }
      .title { flex: 1; font-weight: 600; display: flex; align-items: center; gap: 6px; }
      .body { padding: 16px; display: flex; flex-direction: column; gap: 12px; }
      button { font: inherit; color: inherit; background: var(--secondary-background-color, rgba(255, 255, 255, 0.08)); border: 0; border-radius: 8px; padding: 8px 14px; cursor: pointer; }
      button:disabled { opacity: 0.5; cursor: default; }
      button.primary, a.primary { background: var(--primary-color, #3d7eff); color: #fff; }
      a.second { background: var(--secondary-background-color, rgba(255, 255, 255, 0.08)); color: inherit; }
      a.primary, a.second { border-radius: 8px; padding: 8px 14px; text-decoration: none; }
      button.icon { background: none; padding: 4px; }
      .menu { display: flex; flex-direction: column; padding: 8px 16px; gap: 4px; border-bottom: 1px solid var(--divider-color, rgba(255, 255, 255, 0.08)); }
      .menu button { text-align: left; background: none; }
      textarea { min-height: 72px; resize: vertical; font: inherit; color: inherit; background: var(--secondary-background-color, rgba(255, 255, 255, 0.06)); border: 1px solid var(--divider-color, rgba(255, 255, 255, 0.12)); border-radius: 8px; padding: 8px; }
      .lengths { display: flex; gap: 8px; }
      .lengths button.on { background: var(--primary-color, #3d7eff); color: #fff; }
      .actions { display: flex; gap: 8px; flex-wrap: wrap; }
      .msg { margin: 0; color: var(--secondary-text-color, #bbb); }
      .msg:empty { margin-bottom: -12px; } /* no gap for it */
      .track { margin: 0; font-size: 13px; color: var(--secondary-text-color, #bbb); }
      .hint { margin: 8px 0 0; font-size: 13px; color: var(--secondary-text-color, #bbb); }
      .count { font-size: 18px; font-weight: 600; margin: 0 0 8px; }
      .disclosure p { margin: 0 0 8px; font-size: 13px; line-height: 1.45; }
      .disclosure a { color: var(--primary-color, #3d7eff); }
      .card { margin: 0; }
      .spinner { width: 24px; height: 24px; border: 3px solid rgba(255, 255, 255, 0.2); border-top-color: var(--primary-color, #3d7eff); border-radius: 50%; animation: spin 0.9s linear infinite; }
      @keyframes spin { to { transform: rotate(360deg); } }
    `}});customElements.get("litgui-zones-list")||customElements.define("litgui-zones-list",class extends rt{static get properties(){return{session:{attribute:!1},revision:{type:Number},_menu:{type:String,state:!0}}}constructor(){super(),this.session=null,this._menu="",this._timer=null,this._hold=null,this._held=!1,this._pressed=null,this._broken=new Set,this._onVisible=()=>{this.session.shown="visible"===document.visibilityState,this.session.shown?this.session.refresh():this._release()}}connectedCallback(){super.connectedCallback();let t=Date.now();this._timer=setInterval(()=>{this.session.tick(),"visible"!==document.visibilityState||Date.now()-t<(this.session.away?5e3:this.session.waiting?xs:3e3)||(t=Date.now(),this.session.refresh())},500),document.addEventListener("visibilitychange",this._onVisible),this.updateComplete.then(()=>{this.session.shown=this.isConnected&&"visible"===document.visibilityState,this.session.refresh()})}disconnectedCallback(){super.disconnectedCallback(),clearInterval(this._timer),document.removeEventListener("visibilitychange",this._onVisible),this._release(),this.session.shown=!1,this.session.cancel()}updated(){const t=this.session.question;t&&t!==this._asked&&this.renderRoot.querySelector(".question")?.focus(),this._asked=t,this._giveBack()}_note(t){const e=t.target.closest(".zone")?.dataset.row,i=t.target.closest("button")?.dataset.button;e&&(this._pressed={row:e,button:i})}_giveBack(){if(!this._pressed||this.renderRoot.activeElement||document.activeElement!==document.body)return;const t=[...this.renderRoot.querySelectorAll(".zone")].find(t=>t.dataset.row===this._pressed.row),e=t&&(t.querySelector(`[data-button="${this._pressed.button}"]`)||t.querySelector('[data-button="menu"], [data-button="switch"]'));e&&!e.disabled&&e.focus({preventScroll:!0})}_press(t,e,i){if(t.button>0)return;this._held=!1;const s={};this._hold=s,setTimeout(async()=>{for(;this._hold===s&&(this._held=!0,await this.session.step(e,i));)await new Promise(t=>setTimeout(t,250))},500)}_release(){this._hold=null}_click(t,e,i){this._release(),this._held&&t.detail?this._held=!1:this.session.step(e,i)}render(){const t=this.session;if(!t)return B``;const e=t.outputs;return B`<div @click=${this._note}>
      ${t.reachable?"":B`<p class="msg" role="status">The player isn't answering.</p>`}
      ${[...t.zones].sort((t,e)=>e.isSelf-t.isSelf).map(e=>this._renderZone(t,e))}
      <slot></slot>
      ${t.speakers.items.length?B`
        <h3>Audio outputs</h3>
        ${e.length<t.speakers.items.length?B`<p class="msg">To play on Google Cast speakers, sign in to MyVolumio with Volumio Premium.</p>`:""}
        ${e.length>1?B`<p class="msg">Plays on one at a time.</p>`:""}
        ${e.length>1&&!t.away?B`<details><summary>Several rooms?</summary><p class="msg">Make a speaker group in Google Home.</p></details>`:""}
        ${e.map(e=>this._renderSpeaker(t,e))}
        ${!t.away&&e.length&&(t.awayOpen||t.fromAway)?this._renderFromAway(t):""}
      `:""}
      ${t.away&&!t.fromAway?B`<p class="msg">To use the speakers from here, switch on "Speakers away from home" in Zones at home.</p>`:""}
    </div>`}_renderFromAway(t){const e=t.fromAway;return B`
      <div class="zone" data-row="away">
        <div class="line">
          <div class="who">
            <div class="name">Speakers away from home</div>
            <div class="what">${t.awayOpen?"Use these speakers on litgui.com, up to volume 40. Everyone at home can change this. Automations that react to them run then too.":"Not available right now."}</div>
          </div>
          <button data-button="switch" class="switch ${e?"is":""}" role="switch" aria-checked=${e?"true":"false"} aria-label="Speakers away from home" ?disabled=${!t.reachable||t.busy("away")} @click=${()=>t.setFromAway(!e)}>${e?"On":"Off"}</button>
        </div>
        <p class="note" role="status">${t.note("away")}</p>
      </div>
    `}_renderZone(t,e){const i="play"===e.status,s=!t.reachable||t.busy(e.id),o=e.group?[]:(e.isSelf?t.zones.filter(t=>!t.isSelf&&"play"===t.status):t.zones.filter(t=>t.isSelf)).filter(t=>!t.group),a=e.group?null:e.kept,r=this._menu===e.id&&(o.length>0||!!a),n=t=>{this._menu="",t()};return B`
      <div class="zone" role="group" data-row=${e.id} aria-label=${e.name}>
        <div class="line">
          ${e.art&&!this._broken.has(e.art)?B`<img class="art" src=${e.art} alt="" @error=${()=>{this._broken.add(e.art),this.requestUpdate()}} />`:B`<div class="art"><litgui-icon icon="mdi:music-note"></litgui-icon></div>`}
          <div class="who">
            <div class="name">${i?B`<span class="dot"></span>`:""}<span class="cut">${e.name}</span>${e.isSelf?B`<span class="badge">This player</span>`:""}</div>
            <div class="what cut">${[e.artist,e.title].filter(Boolean).join(" – ")||"Nothing playing"}</div>
            ${e.isSelf?"":B`<div class="what">${e.muted?"Muted":e.fixed?"Fixed volume":`Volume ${e.volume}`}</div>`}
            ${e.group?B`<div class="what">In a group made in Volumio.</div>`:""}
          </div>
          ${"member"===e.group?B`<span class="round"></span>`:B`<button class="round" data-button="play" aria-label=${i?`Pause ${e.name}`:`Play on ${e.name}`} ?disabled=${s} @click=${()=>t.setPlaying(e.id,!i)}>
            <litgui-icon icon=${i?"mdi:pause":"mdi:play"}></litgui-icon>
          </button>`}
          ${o.length||a?B`
            <button class="round" data-button="menu" aria-label="More for ${e.name}" aria-expanded=${r?"true":"false"} @click=${()=>{this._menu=r?"":e.id,t.cancel()}}>
              <litgui-icon icon="mdi:dots-vertical"></litgui-icon>
            </button>`:B`<span class="round"></span>`}
        </div>
        ${r?B`
          <div class="menu">
            ${o.map(i=>B`<button ?disabled=${s||t.moving} @click=${()=>n(()=>t.askMove(i.id,e.id))}>${e.isSelf?`Play here what plays on ${i.name}`:"Play here"}</button>`)}
            ${a?B`<button ?disabled=${s||t.moving} @click=${()=>n(()=>t.askPutBack(e.id))}>Put back its own songs (${a.songs})</button>`:""}
          </div>`:""}
        ${this._renderUnder(t,e.id)}
      </div>
    `}_renderSpeaker(t,e){const i=t.busy(e.id),s=!t.reachable||!e.there,o=o=>B`
      <button class="round" data-button=${o?"up":"down"} aria-label="${o?"Louder":"Quieter"}: ${e.name}" aria-busy=${i?"true":"false"} ?disabled=${s||t.turning(e.id)||o&&!t.canLouder(e)}
        @pointerdown=${t=>this._press(t,e.id,o)} @pointerup=${this._release} @pointerleave=${this._release} @pointercancel=${this._release}
        @contextmenu=${t=>t.preventDefault()} @click=${t=>this._click(t,e.id,o)}>
        <litgui-icon icon=${o?"mdi:plus":"mdi:minus"}></litgui-icon>
      </button>`;return B`
      <div class="zone" role="group" data-row=${e.id} aria-label=${e.name}>
        <div class="line">
          <div class="art"><litgui-icon icon="mdi:speaker"></litgui-icon></div>
          <div class="who">
            <div class="name"><span class="cut">${e.name}</span></div>
            <div class="what cut">${e.there?e.on||null===e.volume||e.fixed?e.kind:`${e.kind}, ${e.muted?"muted":`volume ${e.volume}`}`:"Not reachable"}</div>
          </div>
          ${t.onlyOff(e)&&!e.on?"":t.turningOn(e.id)?B`<button data-button="switch" class="switch" aria-label="Cancel: ${e.name}" @click=${()=>t.turn(e.id,!1)}>Cancel</button>`:B`<button data-button="switch" class="switch ${e.on?"is":""}" role="switch" aria-checked=${e.on?"true":"false"} aria-label=${e.name} ?disabled=${s||i} @click=${()=>t.turn(e.id,!e.on)}>${e.on?"On":"Off"}</button>`}
        </div>
        ${t.onlyOff(e)?B`<p class="msg volume">${$s}</p>`:e.on?ks(e)?B`<p class="msg volume">Set the volume in Google Home.</p>`:e.fixed?B`<p class="msg volume">Its volume is fixed. Its amplifier decides how loud it gets.</p>`:null===e.volume?t.away||e.waits?"":B`<p class="msg volume">Set the volume in Google Home.</p>`:B`
          <div class="line volume">
            ${o(!1)}<span class="vol" aria-label="Volume">${e.volume}</span>${o(!0)}
            <button data-button="mute" class=${e.muted?"is":""} aria-pressed=${e.muted?"true":"false"} ?disabled=${s||i} @click=${()=>t.mute(e.id,!e.muted)}>${e.muted?"Unmute":"Mute"}</button>
          </div>`:""}
        ${this._renderUnder(t,e.id)}
      </div>
    `}_renderUnder(t,e){const i=t.question&&t.question.on===e?t.question:null,s=i?"":t.note(e);return B`
      ${i?B`
        <div class="question" role="group" tabindex="-1" aria-label="Please confirm">
          ${i.text.map(t=>B`<p>${t}</p>`)}
          <div class="line"><button class="is" @click=${()=>t.confirm()}>${i.yes}</button><button @click=${()=>t.cancel()}>Cancel</button></div>
        </div>`:""}
      <p class="note" role="status">${s}${s&&t.count(e)?B`<span aria-hidden="true"> ${t.count(e)}</span>`:""}</p>
    `}static get styles(){return a`
      :host { display: block; }
      p, h3 { margin: 0; }
      h3 { padding: 20px 0 8px; font-size: 12px; font-weight: 600; letter-spacing: 0.06em; text-transform: uppercase; color: var(--secondary-text-color, #bbb); }
      .msg, .note { font-size: 13px; line-height: 1.4; color: var(--secondary-text-color, #bbb); }
      .msg { padding: 12px 0; }
      details .msg { padding-top: 0; }
      summary { padding: 11px 0; font-size: 13px; line-height: 18px; color: var(--secondary-text-color, #bbb); cursor: pointer; }
      summary:focus-visible { outline: 2px solid var(--primary-color, #ef9f27); outline-offset: 1px; }
      .note:not(:empty) { padding-top: 8px; }
      .zone { padding: 12px 0; border-top: 1px solid var(--divider-color, rgba(255, 255, 255, 0.08)); }
      div > .zone:first-child { border-top: none; }
      .line { display: flex; align-items: center; gap: 8px; }
      .art {
        flex: none; width: 48px; height: 48px; margin-right: 4px; border-radius: 8px; object-fit: cover;
        display: flex; align-items: center; justify-content: center; color: var(--secondary-text-color, #bbb); background: var(--secondary-background-color, rgba(255, 255, 255, 0.08));
      }
      .who { flex: 1; min-width: 0; }
      .name { display: flex; align-items: center; gap: 6px; font-size: 15px; font-weight: 500; }
      .cut { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .what { font-size: 13px; line-height: 1.4; color: var(--secondary-text-color, #bbb); }
      .dot { flex: none; width: 8px; height: 8px; border-radius: 50%; background: #3fa66f; }
      .badge { flex: none; padding: 2px 8px; border: 1px solid var(--divider-color, rgba(255, 255, 255, 0.2)); border-radius: 10px; font-size: 11px; font-weight: 400; color: var(--secondary-text-color, #bbb); }
      .menu { display: flex; flex-direction: column; gap: 8px; padding-top: 12px; }
      .menu button { text-align: left; }
      .question { margin-top: 12px; padding: 12px; border: 1px solid var(--primary-color, #ef9f27); border-radius: 8px; outline: none; }
      .question p { font-size: 14px; line-height: 1.45; margin-bottom: 8px; }
      .volume { padding: 8px 0 0 60px; }
      .vol { min-width: 32px; text-align: center; font-variant-numeric: tabular-nums; font-size: 16px; }
      button {
        font: inherit; font-size: 14px; color: inherit; min-height: 40px; min-width: 56px; padding: 0 14px; border: 1px solid transparent; border-radius: 8px; cursor: pointer;
        background: var(--secondary-background-color, rgba(255, 255, 255, 0.08));
        touch-action: manipulation; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none;
      }
      button.is { border-color: var(--primary-color, #ef9f27); color: var(--primary-color, #ef9f27); }
      button[aria-busy="true"] { opacity: 0.7; }
      button:disabled { opacity: 0.45; cursor: default; }
      button:focus-visible { outline: 2px solid var(--primary-color, #ef9f27); outline-offset: 1px; }
      .round { flex: none; min-width: 40px; width: 40px; padding: 0; border-radius: 50%; display: inline-flex; align-items: center; justify-content: center; }
      .switch { flex: none; border-radius: 20px; }
    `}});const Ao=(t,e,i)=>{const s=new Map;for(let o=e;o<=i;o++)s.set(t[o],o);return s},Co=us(class extends hs{constructor(t){if(super(t),t.type!==ls)throw Error("repeat() can only be used in text expressions")}dt(t,e,i){let s;void 0===i?i=e:void 0!==e&&(s=e);const o=[],a=[];let r=0;for(const e of t)o[r]=s?s(e,r):r,a[r]=i(e,r),r++;return{values:a,keys:o}}render(t,e,i){return this.dt(t,e,i).values}update(t,[e,i,s]){const o=(t=>t._$AH)(t),{values:a,keys:r}=this.dt(e,i,s);if(!Array.isArray(o))return this.ut=r,a;const n=this.ut??=[],l=[];let c,d,u=0,h=o.length-1,p=0,m=a.length-1;for(;u<=h&&p<=m;)if(null===o[u])u++;else if(null===o[h])h--;else if(n[u]===r[p])l[p]=wo(o[u],a[p]),u++,p++;else if(n[h]===r[m])l[m]=wo(o[h],a[m]),h--,m--;else if(n[u]===r[m])l[m]=wo(o[u],a[m]),fo(t,l[m+1],o[u]),u++,m--;else if(n[h]===r[p])l[p]=wo(o[h],a[p]),fo(t,o[u],o[h]),h--,p++;else if(void 0===c&&(c=Ao(r,p,m),d=Ao(n,u,h)),c.has(n[u]))if(c.has(n[h])){const e=d.get(r[p]),i=void 0!==e?o[e]:null;if(null===i){const e=fo(t,o[u]);wo(e,a[p]),l[p]=e}else l[p]=wo(i,a[p]),fo(t,o[u],i),o[e]=null;p++}else $o(o[h]),h--;else $o(o[u]),u++;for(;p<=m;){const e=fo(t,l[m+1]);wo(e,a[p]),l[p++]=e}for(;u<=h;){const t=o[u++];null!==t&&$o(t)}return this.ut=r,ko(t,l),N}});customElements.get("litgui-devices-list")||customElements.define("litgui-devices-list",class extends rt{static get properties(){return{session:{attribute:!1},revision:{type:Number},below:{type:Boolean}}}constructor(){super(),this.below=!1,this.session=null,this._timer=null,this._hold=null,this._held=!1,this._onVisible=()=>"visible"===document.visibilityState?this.session.refresh():this._release()}connectedCallback(){super.connectedCallback();let t=Date.now();this._timer=setInterval(()=>{this.session.tick(),"visible"!==document.visibilityState||Date.now()-t<(this.session.waiting?2e3:5e3)||(t=Date.now(),this.session.refresh())},500),document.addEventListener("visibilitychange",this._onVisible),this.updateComplete.then(()=>this.session.refresh())}disconnectedCallback(){super.disconnectedCallback(),clearInterval(this._timer),document.removeEventListener("visibilitychange",this._onVisible),this._release()}_tap(t,e,i){return this.session.tap(t,e,i)}_press(t,e,i){if(t.button>0)return;this._held=!1;const s={key:e.key,up:i};this._hold=s,setTimeout(()=>this._keepGoing(s),500)}async _keepGoing(t){for(;this._hold===t;){this._held=!0;const e=this.session.items.find(e=>e.key===t.key);if(!e||!this._canVolume(e,t.up)||!await this._volume(e,t.up))break;await new Promise(t=>setTimeout(t,250))}this._hold===t&&(this._hold=null)}_release(){this._hold=null}_click(t,e,i){this._release(),this._held&&t.detail?this._held=!1:this._volume(e,i)}_volume(t,e){const i=t.press||2;return this._tap(t,"volume",e?i:-i)}_canVolume(t,e){return this.session.usable&&null!==t.vol&&!(e&&0===t.press)}render(){const t=this.session;if(!t)return B``;const e=this.below&&!t.reachable?"":t.message,i=t.items.filter(t=>"media_player"===t.kind||"switch"===t.kind),s=t.items.filter(t=>"scene"===t.kind||"script"===t.kind);return B`
      <h3>Home control</h3>
      <p class="msg" role="status">${e}</p>
      ${t.reachable&&"paused"===t.link?B`<details><summary>Why?</summary><p class="hint">Home Assistant may be restarting: then they come back here by themselves. Or this was switched off there.</p></details>`:""}
      ${Co(i,t=>t.key,e=>this._renderRow(t,e))}
      ${i.some(t=>"media_player"===t.kind&&!Fs(t))?B`<details><summary>Device not reachable?</summary><p class="hint">${qs}</p></details>`:""}
      ${s.length?B`
        <div class="runs">${Co(s,t=>t.key,e=>B`
          <button ?disabled=${!t.usable||!Fs(e)||!e.can.includes("run")||t.busy(e,"main")} @click=${()=>this._tap(e,"run")}>${e.name}</button>
        `)}</div>
        <p class="note" role="status">${s.map(e=>t.note(e)?B`<span>${e.name}: ${t.note(e)}</span>`:"")}</p>
      `:""}
    `}_renderRow(t,e){const i=t=>e.can.includes(t),s=Fs(e),o=!t.usable||!s,a=o||t.busy(e,"main"),r=o||t.busy(e,"sound"),n=t.note(e);return B`
      <div class="device ${o?"grey":""}" role="group" aria-label=${e.name}>
        <div class="name">${e.name}${e.assumed&&s?B` <span class="hint">state assumed</span>`:""}</div>
        ${s?B`
          ${i("on")||i("off")||i("source")?B`
            <div class="line">
              ${i("on")?B`<button class=${Gs(e)?"is":""} aria-pressed=${Gs(e)} ?disabled=${a} @click=${()=>this._tap(e,"on")}>On</button>`:""}
              ${i("off")?B`<button class=${Qs(e)?"is":""} aria-pressed=${Qs(e)} ?disabled=${a} @click=${()=>this._tap(e,"off")}>Off</button>`:""}
              ${i("source")&&e.sources.length?this._renderSource(e,a):""}
            </div>`:""}
          ${i("volume")||i("mute")||i("unmute")?B`
            <div class="line">
              ${i("volume")?B`
                ${this._renderVolume(e,!1,"mdi:minus","Quieter",r)}
                <span class="vol" aria-label="Volume">${e.vol??"–"}</span>
                ${this._renderVolume(e,!0,"mdi:plus","Louder",r)}`:""}
              ${i("mute")&&!0!==e.muted?B`<button ?disabled=${r} @click=${()=>this._tap(e,"mute")}>Mute</button>`:""}
              ${i("unmute")&&!1!==e.muted?B`<button class=${e.muted?"is":""} ?disabled=${r} @click=${()=>this._tap(e,"unmute")}>Unmute</button>`:""}
            </div>`:""}
        `:B`<p class="hint">${Ps}</p>`}
        <p class="note" role="status">${n}</p>
      </div>
    `}_renderSource(t,e){const i=t.sources.includes(t.source);return B`
      <select aria-label="Source" ?disabled=${e} .value=${So(i?t.source:"")} @change=${e=>{const s=e.target.value;e.target.value=i?t.source:"",this._tap(t,"source",s)}}>
        ${i?"":B`<option value="" disabled ?selected=${!i}>${t.source||"Source"}</option>`}
        ${t.sources.map(e=>B`<option value=${e} ?selected=${e===t.source}>${e}</option>`)}
      </select>
    `}_renderVolume(t,e,i,s,o){return B`
      <button class="round" aria-label=${s} aria-busy=${o} ?disabled=${!this._canVolume(t,e)}
        @pointerdown=${i=>this._press(i,t,e)} @pointerup=${this._release} @pointerleave=${this._release} @pointercancel=${this._release}
        @contextmenu=${t=>t.preventDefault()} @click=${i=>this._click(i,t,e)}>
        <litgui-icon icon=${i}></litgui-icon>
      </button>
    `}static get styles(){return a`
      :host { display: block; }
      p, h3 { margin: 0; }
      h3 { padding: 20px 0 8px; font-size: 12px; font-weight: 600; letter-spacing: 0.06em; text-transform: uppercase; color: var(--secondary-text-color, #bbb); }
      .msg:not(:empty) { padding: 12px 0; }
      .msg, .note, .hint { font-size: 13px; line-height: 1.4; color: var(--secondary-text-color, #bbb); }
      .hint { font-weight: 400; }
      summary { padding: 11px 0; font-size: 13px; line-height: 18px; color: var(--secondary-text-color, #bbb); cursor: pointer; }
      summary:focus-visible { outline: 2px solid var(--primary-color, #ef9f27); outline-offset: 1px; }
      .device { padding: 12px 0 4px; }
      .device, .runs { border-top: 1px solid var(--divider-color, rgba(255, 255, 255, 0.08)); }
      .device.grey .name { color: var(--secondary-text-color, #bbb); }
      .name { font-size: 15px; font-weight: 500; overflow-wrap: anywhere; }
      .line { display: flex; align-items: center; gap: 8px; margin-top: 8px; }
      .note { min-height: 18px; margin-top: 4px; } /* always there: no button moves under the finger */
      .note span { display: block; }
      .runs { display: flex; flex-wrap: wrap; gap: 8px; padding-top: 16px; }
      button, select {
        font: inherit; font-size: 14px; color: inherit; min-height: 40px; min-width: 56px; padding: 0 14px; border: 1px solid transparent; border-radius: 8px; cursor: pointer;
        background: var(--secondary-background-color, rgba(255, 255, 255, 0.08));
        touch-action: manipulation; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none;
      }
      button.is { border-color: var(--primary-color, #ef9f27); color: var(--primary-color, #ef9f27); }
      button[aria-busy="true"] { opacity: 0.7; }
      button:disabled, select:disabled { opacity: 0.45; cursor: default; }
      button:focus-visible, select:focus-visible { outline: 2px solid var(--primary-color, #ef9f27); outline-offset: 1px; }
      select { flex: 1; min-width: 0; text-overflow: ellipsis; }
      option { background: var(--card-background-color, #1c1c1e); color: var(--primary-text-color, #fff); }
      button.round { min-width: 40px; width: 40px; padding: 0; border-radius: 50%; display: inline-flex; align-items: center; justify-content: center; }
      .vol { min-width: 32px; text-align: center; font-variant-numeric: tabular-nums; font-size: 16px; }
    `}});const To=["pointerup","pointercancel","blur"];customElements.get("litgui-zones-sheet")||customElements.define("litgui-zones-sheet",class extends rt{static get properties(){return{open:{type:Boolean,reflect:!0},mobile:{type:Boolean,reflect:!0},session:{attribute:!1},revision:{type:Number},home:{attribute:!1},homeRevision:{type:Number},_place:{state:!0}}}constructor(){super(),this.open=!1,this.mobile=!1,this.session=null,this.home=null,this._place="",this._last=!1,this._pressed=!1,this._shown={there:!1,revision:0},this._releasing=null,this._onRelease=t=>{"blur"===t.type&&t.target!==window||(clearTimeout(this._releasing),this._releasing=setTimeout(()=>this._release(),60))},this._opener=null,this._onKey=t=>{"Escape"===t.key&&this._close()}}updated(t){if(t.has("open"))if(this.open){for(this._opener=document.activeElement;this._opener?.shadowRoot?.activeElement;)this._opener=this._opener.shadowRoot.activeElement;window.addEventListener("keydown",this._onKey),this.renderRoot.querySelector(".close")?.focus({preventScroll:!0}),this.session.offered||!this.home?.offered?this._place="above":this._findPlace()}else this._place="",this._last=!1,this._release(),window.removeEventListener("keydown",this._onKey),document.activeElement===document.body&&this._opener?.isConnected&&this._opener.focus({preventScroll:!0})}async _findPlace(){const t=this._opening={};await Promise.race([this.session.refresh(),new Promise(t=>setTimeout(t,1500))]),this._opening===t&&this.open&&!this._place&&(this._place=this.session.offered?"above":"below")}disconnectedCallback(){super.disconnectedCallback(),this._release(),window.removeEventListener("keydown",this._onKey)}_press(t){t.button>0||t.composedPath().some(t=>"litgui-devices-list"===t.localName)||(clearTimeout(this._releasing),this._pressed=!0,To.forEach(t=>window.addEventListener(t,this._onRelease,!0)))}_release(){clearTimeout(this._releasing),this._pressed&&(this._pressed=!1,To.forEach(t=>window.removeEventListener(t,this._onRelease,!0)),this.requestUpdate())}_keepKey(t){"Escape"!==t.key&&t.stopPropagation()}_close(){this.dispatchEvent(new CustomEvent("litgui-zones-close",{bubbles:!0,composed:!0}))}render(){if(!this.open||!this.session)return B``;const t=this.session.offered||!this.home?.offered;this._pressed||(this._shown={there:!!this.home?.offered,revision:this.homeRevision});const{there:e,revision:i}=this._shown;"above"!==this._place||e||(this._last=!0);const s=this._place&&e?B`<litgui-devices-list .session=${this.home} .revision=${i} .below=${t&&"above"===this._place&&!this.session.reachable}></litgui-devices-list>`:"",o=t&&"above"===this._place&&!this._last,a=t?B`<litgui-zones-list .session=${this.session} .revision=${this.revision}>${o?s:""}</litgui-zones-list>`:"";return B`
      ${this.mobile?B`<div class="scrim" @click=${this._close}></div>`:""}
      <section class="sheet" role="dialog" aria-label="Zones" @keydown=${this._keepKey} @pointerdown=${this._press}>
        <header>
          <span class="title">Zones</span>
          <button class="close" aria-label="Close" @click=${this._close}><litgui-icon icon="mdi:close"></litgui-icon></button>
        </header>
        ${this._place?"":B`<p class="msg" role="status">Loading…</p>`}
        ${"above"===this._place?a:""}
        ${o?"":s}
        ${"below"===this._place?a:""}
      </section>
    `}static get styles(){return a`
      /* Below the player bar (100) and everything that opens over the page. */
      :host { position: fixed; z-index: 95; right: 16px; bottom: calc(var(--volumio-player-bar-height, 80px) + 12px); display: none; }
      :host([open]) { display: block; }
      :host([mobile]) { inset: 0 0 calc(var(--volumio-mobile-mini-height, 64px) + env(safe-area-inset-bottom, 0px)) 0; }
      .scrim { position: absolute; inset: 0; background: rgba(0, 0, 0, 0.5); }
      .sheet {
        width: 380px; max-height: calc(100dvh - var(--volumio-player-bar-height, 80px) - 90px); overflow: auto;
        overscroll-behavior: contain; box-sizing: border-box;
        background: var(--card-background-color, #1c1c1e); color: var(--primary-text-color, #fff);
        border: 1px solid var(--divider-color, rgba(255, 255, 255, 0.12)); border-radius: 16px; box-shadow: 0 4px 24px rgba(0, 0, 0, 0.5);
      }
      :host([mobile]) .sheet {
        position: absolute; right: 0; bottom: 0; left: 0; width: auto; max-width: 520px; margin: 0 auto; max-height: 80%;
        border-width: 1px 0 0; border-radius: 16px 16px 0 0;
      }
      header { position: sticky; top: 0; z-index: 1; display: flex; align-items: center; padding: 8px 8px 8px 16px; background: inherit; border-bottom: 1px solid var(--divider-color, rgba(255, 255, 255, 0.08)); }
      .title { flex: 1; font-weight: 600; }
      .msg { margin: 0; padding: 16px; font-size: 13px; color: var(--secondary-text-color, #bbb); }
      litgui-zones-list { padding: 4px 16px 16px; }
      litgui-devices-list { padding: 0 16px 16px; }
      litgui-zones-list > litgui-devices-list { padding: 0; }
      litgui-zones-list + litgui-devices-list { margin-top: -16px; }
      .close { min-width: 40px; min-height: 40px; padding: 0; border: none; border-radius: 8px; background: none; color: inherit; cursor: pointer; }
      .close:focus-visible { outline: 2px solid var(--primary-color, #ef9f27); outline-offset: 1px; }
    `}});customElements.define("volumio-playlist-list",class extends rt{static get properties(){return{playlists:{type:Array},loading:{type:Boolean},_showCreateInput:{type:Boolean,state:!0},_createName:{type:String,state:!0}}}static get styles(){return a`
      :host {
        display: block;
        padding: var(--volumio-space-lg, 24px);
      }

      .header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        margin-bottom: var(--volumio-space-lg, 24px);
      }

      .title {
        font-size: 24px;
        font-weight: 700;
        color: var(--primary-text-color);
      }

      .count {
        font-size: 14px;
        color: var(--secondary-text-color);
        margin-left: 12px;
      }

      .create-btn {
        padding: 8px 20px;
        border-radius: 20px;
        border: none;
        background: var(--primary-color, #03a9f4);
        color: #fff;
        font-size: 14px;
        font-weight: 500;
        cursor: pointer;
        display: flex;
        align-items: center;
        gap: 6px;
        transition: opacity 0.15s;
      }

      .create-btn:hover {
        opacity: 0.85;
      }

      .create-btn litgui-icon {
        --mdc-icon-size: 18px;
      }

      /* ── Create input ──────────────── */
      .create-row {
        display: flex;
        align-items: center;
        gap: 8px;
        margin-bottom: var(--volumio-space-md, 16px);
        padding: 8px 12px;
        background: var(--card-background-color, #1e1e1e);
        border: 1px solid var(--divider-color, rgba(255, 255, 255, 0.12));
        border-radius: 8px;
      }

      .create-row input {
        flex: 1;
        border: none;
        background: transparent;
        color: var(--primary-text-color);
        font-size: 14px;
        outline: none;
        min-width: 0;
      }

      .create-row input::placeholder {
        color: var(--secondary-text-color, #888);
      }

      .create-row button {
        padding: 6px 16px;
        border-radius: 14px;
        border: none;
        font-size: 13px;
        cursor: pointer;
      }

      .create-row .save-btn {
        background: var(--primary-color, #03a9f4);
        color: #fff;
      }

      .create-row .cancel-btn {
        background: var(--divider-color, rgba(255, 255, 255, 0.12));
        color: var(--primary-text-color);
      }

      /* ── Playlist items ────────────── */
      .playlist-list {
        border: 1px solid var(--divider-color, rgba(255, 255, 255, 0.06));
        border-radius: 8px;
        overflow: hidden;
      }

      .playlist-item {
        display: flex;
        align-items: center;
        gap: 12px;
        padding: 12px 16px;
        cursor: pointer;
        transition: background 0.1s;
        border-bottom: 1px solid var(--divider-color, rgba(255, 255, 255, 0.04));
      }

      .playlist-item:last-child {
        border-bottom: none;
      }

      .playlist-item:hover {
        background: var(--divider-color, rgba(255, 255, 255, 0.06));
      }

      .playlist-icon {
        width: 40px;
        height: 40px;
        border-radius: 4px;
        background: var(--divider-color, rgba(255, 255, 255, 0.08));
        display: flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
      }

      .playlist-icon litgui-icon {
        --mdc-icon-size: 20px;
        color: var(--secondary-text-color);
      }

      .playlist-name {
        flex: 1;
        font-size: 16px;
        font-weight: 500;
        color: var(--primary-text-color);
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }

      .playlist-context {
        width: 32px;
        height: 32px;
        border-radius: 50%;
        border: none;
        background: transparent;
        color: var(--secondary-text-color);
        cursor: pointer;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 0;
        opacity: 0;
        transition: opacity 0.1s;
      }

      .playlist-item:hover .playlist-context {
        opacity: 1;
      }

      .playlist-context:hover {
        background: var(--divider-color, rgba(255, 255, 255, 0.08));
        color: var(--primary-text-color);
      }

      .playlist-context litgui-icon {
        --mdc-icon-size: 18px;
      }

      /* ── Empty state ───────────────── */
      .empty-state {
        text-align: center;
        padding: 64px 24px;
        color: var(--secondary-text-color);
      }

      .empty-state litgui-icon {
        --mdc-icon-size: 48px;
        opacity: 0.3;
        margin-bottom: 16px;
      }

      .empty-state .empty-title {
        font-size: 18px;
        font-weight: 600;
        color: var(--primary-text-color);
        margin-bottom: 8px;
      }

      .empty-state .empty-desc {
        font-size: 14px;
        max-width: 360px;
        margin: 0 auto;
        line-height: 1.5;
      }

      /* ── Loading ───────────────────── */
      @keyframes shimmer {
        0% { opacity: 0.3; }
        50% { opacity: 0.15; }
        100% { opacity: 0.3; }
      }

      .skeleton-item {
        display: flex;
        align-items: center;
        gap: 12px;
        padding: 12px 16px;
      }

      .skeleton-icon {
        width: 40px;
        height: 40px;
        border-radius: 4px;
        background: var(--secondary-text-color, #888);
        animation: shimmer 1.4s ease-in-out infinite;
      }

      .skeleton-text {
        height: 16px;
        border-radius: 4px;
        background: var(--secondary-text-color, #888);
        animation: shimmer 1.4s ease-in-out infinite;
      }

      .skeleton-text.wide { width: 45%; }
      .skeleton-text.medium { width: 30%; }
    `}constructor(){super(),this.playlists=[],this.loading=!1,this._showCreateInput=!1,this._createName=""}render(){return this.loading?this._renderSkeleton():B`
      <div class="header">
        <div>
          <span class="title">Playlists</span>
          ${this.playlists.length>0?B`<span class="count">${this.playlists.length} playlist${1!==this.playlists.length?"s":""}</span>`:""}
        </div>
        <button class="create-btn" @click=${this._onCreateClick}>
          <litgui-icon icon="mdi:plus"></litgui-icon> New Playlist
        </button>
      </div>

      ${this._showCreateInput?B`
        <div class="create-row">
          <input
            type="text"
            placeholder="Playlist name"
            .value=${this._createName}
            @input=${t=>{this._createName=t.target.value}}
            @keydown=${this._onCreateKeydown}
          />
          <button class="save-btn" @click=${this._onCreateConfirm}>Create</button>
          <button class="cancel-btn" @click=${()=>{this._showCreateInput=!1}}>Cancel</button>
        </div>
      `:""}

      ${0===this.playlists.length?B`
          <div class="empty-state">
            <litgui-icon icon="mdi:playlist-music-outline"></litgui-icon>
            <div class="empty-title">No playlists yet</div>
            <div class="empty-desc">Create one from the queue or while browsing.</div>
          </div>
        `:B`
          <div class="playlist-list">
            ${this.playlists.map(t=>B`
              <div
                class="playlist-item"
                @click=${()=>this._onSelect(t)}
                @contextmenu=${e=>this._onContextMenu(e,t)}
              >
                <div class="playlist-icon">
                  <litgui-icon icon="mdi:playlist-music"></litgui-icon>
                </div>
                <div class="playlist-name">${t.title}</div>
                <button
                  class="playlist-context"
                  @click=${e=>this._onDotsClick(e,t)}
                  title="More actions"
                >
                  <litgui-icon icon="mdi:dots-vertical"></litgui-icon>
                </button>
              </div>
            `)}
          </div>
        `}
    `}_renderSkeleton(){return B`
      <div class="header">
        <span class="title">Playlists</span>
      </div>
      <div class="playlist-list">
        ${Array(4).fill(0).map(()=>B`
          <div class="skeleton-item">
            <div class="skeleton-icon"></div>
            <div class="skeleton-text wide"></div>
          </div>
        `)}
      </div>
    `}_onSelect(t){this.dispatchEvent(new CustomEvent("volumio-playlist-select",{detail:{name:t.title,uri:t.uri},bubbles:!0,composed:!0}))}_onCreateClick(){this._showCreateInput=!0,this._createName="",this.updateComplete.then(()=>{const t=this.shadowRoot?.querySelector(".create-row input");t&&t.focus()})}_onCreateKeydown(t){"Enter"===t.key&&this._onCreateConfirm(),"Escape"===t.key&&(this._showCreateInput=!1)}_onCreateConfirm(){const t=this._createName.trim();t&&(this._showCreateInput=!1,this.dispatchEvent(new CustomEvent("volumio-playlist-create",{detail:{name:t},bubbles:!0,composed:!0})))}_onDotsClick(t,e){t.stopPropagation(),t.preventDefault();const i=t.currentTarget.getBoundingClientRect();this._fireContextMenu(i.right,i.bottom,e)}_onContextMenu(t,e){t.preventDefault(),t.stopPropagation(),this._fireContextMenu(t.clientX,t.clientY,e)}_fireContextMenu(t,e,i){this.dispatchEvent(new CustomEvent("volumio-context-menu",{detail:{title:i.title,uri:i.uri,service:i.service||"",type:"playlist",x:t,y:e,context:"playlist"},bubbles:!0,composed:!0}))}});customElements.define("volumio-playlist-detail",class extends rt{static get properties(){return{playlistName:{type:String,attribute:"playlist-name"},playlistUri:{type:String,attribute:"playlist-uri"},tracks:{type:Array},loading:{type:Boolean},currentUri:{type:String,attribute:"current-uri"},volumioUrl:{type:String,attribute:"volumio-url"},configEntryId:{type:String,attribute:"config-entry-id"},_confirmDelete:{type:Boolean,state:!0}}}static get styles(){return a`
      :host {
        display: block;
        padding: var(--volumio-space-lg, 24px);
      }

      /* ── Header ──────────────────────── */
      .playlist-header {
        display: flex;
        align-items: center;
        gap: var(--volumio-space-lg, 24px);
        margin-bottom: var(--volumio-space-xl, 32px);
      }

      .playlist-icon-box {
        width: 120px;
        height: 120px;
        border-radius: 8px;
        background: var(--divider-color, rgba(255, 255, 255, 0.08));
        display: flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
      }

      .playlist-icon-box litgui-icon {
        --mdc-icon-size: 48px;
        color: var(--secondary-text-color);
        opacity: 0.5;
      }

      .playlist-meta {
        display: flex;
        flex-direction: column;
        gap: var(--volumio-space-xs, 4px);
        min-width: 0;
      }

      .meta-type {
        font-size: 12px;
        font-weight: 600;
        text-transform: uppercase;
        letter-spacing: 0.5px;
        color: var(--secondary-text-color);
      }

      .playlist-title {
        font-size: 28px;
        font-weight: 700;
        color: var(--primary-text-color);
        line-height: 1.2;
        overflow: hidden;
        text-overflow: ellipsis;
        display: -webkit-box;
        -webkit-line-clamp: 2;
        -webkit-box-orient: vertical;
      }

      .meta-details {
        display: flex;
        align-items: center;
        gap: var(--volumio-space-sm, 8px);
        flex-wrap: wrap;
        margin-top: var(--volumio-space-xs, 4px);
      }

      .meta-details .detail {
        font-size: 13px;
        color: var(--secondary-text-color);
      }

      .meta-details .sep {
        color: var(--secondary-text-color);
        opacity: 0.4;
      }

      .playlist-actions {
        display: flex;
        gap: var(--volumio-space-sm, 8px);
        margin-top: var(--volumio-space-md, 16px);
      }

      .action-btn {
        padding: 10px 24px;
        border-radius: 20px;
        border: none;
        font-size: 14px;
        font-weight: 500;
        cursor: pointer;
        display: flex;
        align-items: center;
        gap: 6px;
        transition: opacity 0.15s;
      }

      .action-btn:hover {
        opacity: 0.85;
      }

      .action-btn litgui-icon {
        --mdc-icon-size: 20px;
      }

      .action-btn.primary {
        background: var(--primary-color, #03a9f4);
        color: #fff;
      }

      .action-btn.secondary {
        background: var(--divider-color, rgba(255, 255, 255, 0.12));
        color: var(--primary-text-color);
      }

      .action-btn.danger {
        background: transparent;
        color: var(--error-color, #ef5350);
        border: 1px solid var(--error-color, #ef5350);
      }

      /* ── Confirm bar ───────────────── */
      .confirm-bar {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 12px;
        padding: 10px 16px;
        background: var(--error-color, #ef5350);
        color: #fff;
        border-radius: 8px;
        margin-bottom: var(--volumio-space-md, 16px);
        font-size: 14px;
      }

      .confirm-bar button {
        padding: 4px 16px;
        border-radius: 12px;
        border: none;
        font-size: 13px;
        font-weight: 600;
        cursor: pointer;
      }

      .confirm-bar .btn-yes {
        background: #fff;
        color: var(--error-color, #ef5350);
      }

      .confirm-bar .btn-no {
        background: rgba(255, 255, 255, 0.2);
        color: #fff;
      }

      /* ── Track list ──────────────────── */
      .track-list {
        border: 1px solid var(--divider-color, rgba(255, 255, 255, 0.06));
        border-radius: 8px;
        overflow: hidden;
      }

      .track-list-header {
        display: grid;
        grid-template-columns: 40px 1fr 1fr 0.8fr 32px 32px;
        align-items: center;
        height: 36px;
        padding: 0 12px;
        gap: 8px;
        font-size: 11px;
        font-weight: 600;
        text-transform: uppercase;
        letter-spacing: 0.5px;
        color: var(--secondary-text-color);
        border-bottom: 1px solid var(--divider-color, rgba(255, 255, 255, 0.06));
        background: var(--card-background-color, #1e1e1e);
      }

      .track-list-header .hdr-duration {
        text-align: right;
      }

      .track-row-wrap {
        display: flex;
        align-items: center;
      }

      .track-remove {
        width: 32px;
        height: 32px;
        border-radius: 50%;
        border: none;
        background: transparent;
        color: var(--secondary-text-color);
        cursor: pointer;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 0;
        opacity: 0;
        transition: opacity 0.1s;
        flex-shrink: 0;
      }

      .track-row-wrap:hover .track-remove {
        opacity: 1;
      }

      .track-remove:hover {
        background: var(--divider-color, rgba(255, 255, 255, 0.08));
        color: var(--error-color, #ef5350);
      }

      .track-remove litgui-icon {
        --mdc-icon-size: 16px;
      }

      /* ── Empty state ───────────────── */
      .empty-state {
        text-align: center;
        padding: 64px 24px;
        color: var(--secondary-text-color);
      }

      .empty-state litgui-icon {
        --mdc-icon-size: 48px;
        opacity: 0.3;
        margin-bottom: 16px;
      }

      .empty-state .empty-title {
        font-size: 18px;
        font-weight: 600;
        color: var(--primary-text-color);
        margin-bottom: 8px;
      }

      .empty-state .empty-desc {
        font-size: 14px;
      }

      /* ── Loading ───────────────────── */
      @keyframes shimmer {
        0% { opacity: 0.3; }
        50% { opacity: 0.15; }
        100% { opacity: 0.3; }
      }

      .skeleton-header {
        display: flex;
        gap: var(--volumio-space-lg, 24px);
        margin-bottom: var(--volumio-space-xl, 32px);
      }

      .skeleton-icon {
        width: 120px;
        height: 120px;
        border-radius: 8px;
        background: var(--secondary-text-color, #888);
        animation: shimmer 1.4s ease-in-out infinite;
        flex-shrink: 0;
      }

      .skeleton-meta {
        flex: 1;
        display: flex;
        flex-direction: column;
        justify-content: flex-end;
        gap: 8px;
      }

      .skeleton-bar {
        border-radius: 4px;
        background: var(--secondary-text-color, #888);
        animation: shimmer 1.4s ease-in-out infinite;
      }

      .skeleton-bar.title { width: 50%; height: 28px; }
      .skeleton-bar.detail { width: 30%; height: 14px; }

      .skeleton-tracks {
        display: flex;
        flex-direction: column;
        gap: 4px;
      }

      .skeleton-track {
        height: 48px;
        border-radius: 4px;
        background: var(--secondary-text-color, #888);
        animation: shimmer 1.4s ease-in-out infinite;
      }

      /* ── Responsive ──────────────────── */
      @media (max-width: 768px) {
        .playlist-header {
          flex-direction: column;
          align-items: center;
          text-align: center;
        }

        .playlist-icon-box {
          width: 100px;
          height: 100px;
        }

        .playlist-meta {
          align-items: center;
        }

        .playlist-actions {
          justify-content: center;
          flex-wrap: wrap;
        }

        .track-list-header {
          grid-template-columns: 40px 1fr 0.8fr 60px 32px;
        }

        .track-list-header .hdr-album {
          display: none;
        }
      }
    `}constructor(){super(),this.playlistName="",this.playlistUri="",this.tracks=[],this.loading=!1,this.currentUri="",this.volumioUrl="",this._confirmDelete=!1}render(){if(this.loading)return this._renderSkeleton();const t=this.tracks.length,e=this.tracks.reduce((t,e)=>t+(e.duration||0),0);return B`
      <div class="playlist-header">
        <div class="playlist-icon-box">
          <litgui-icon icon="mdi:playlist-music"></litgui-icon>
        </div>
        <div class="playlist-meta">
          <span class="meta-type">Playlist</span>
          <div class="playlist-title">${this.playlistName||"Unknown Playlist"}</div>
          <div class="meta-details">
            ${t>0?B`<span class="detail">${t} track${1!==t?"s":""}</span>`:""}
            ${t>0&&e>0?B`<span class="sep">·</span>`:""}
            ${e>0?B`<span class="detail">${yt(e)}</span>`:""}
          </div>
          <div class="playlist-actions">
            <button class="action-btn primary" @click=${this._playAll} ?disabled=${0===t}>
              <litgui-icon icon="mdi:play"></litgui-icon> Play
            </button>
            <button class="action-btn secondary" @click=${this._enqueueAll} ?disabled=${0===t}>
              <litgui-icon icon="mdi:playlist-plus"></litgui-icon> Enqueue
            </button>
            <button class="action-btn danger" @click=${()=>{this._confirmDelete=!0}}>
              <litgui-icon icon="mdi:delete-outline"></litgui-icon> Delete
            </button>
          </div>
        </div>
      </div>

      ${this._confirmDelete?B`
        <div class="confirm-bar">
          <span>Delete "${this.playlistName}"?</span>
          <button class="btn-yes" @click=${this._deletePlaylist}>Yes, delete</button>
          <button class="btn-no" @click=${()=>{this._confirmDelete=!1}}>Cancel</button>
        </div>
      `:""}

      ${0===t?B`
          <div class="empty-state">
            <litgui-icon icon="mdi:playlist-music-outline"></litgui-icon>
            <div class="empty-title">Empty playlist</div>
            <div class="empty-desc">Add tracks from browse or search.</div>
          </div>
        `:B`
          <div class="track-list">
            <div class="track-list-header">
              <span>#</span>
              <span>Title</span>
              <span>Artist</span>
              <span class="hdr-album">Album</span>
              <span></span>
              <span></span>
            </div>
            ${this.tracks.map((t,e)=>{const i=xt(t.albumart,this.volumioUrl,this.configEntryId);return B`
                <div class="track-row-wrap">
                  <volumio-track-card
                    style="flex:1;min-width:0"
                    .index=${e+1}
                    title="${t.title||t.name||""}"
                    artist="${t.artist||""}"
                    album="${t.album||""}"
                    .duration=${t.duration||0}
                    uri="${t.uri||""}"
                    albumart="${i}"
                    service="${t.service||""}"
                    type="${t.type||"song"}"
                    ?is-playing=${t.uri===this.currentUri}
                    @volumio-track-click=${this._onTrackClick}
                  ></volumio-track-card>
                  <button
                    class="track-remove"
                    @click=${e=>this._onRemoveTrack(e,t)}
                    title="Remove from playlist"
                  >
                    <litgui-icon icon="mdi:close"></litgui-icon>
                  </button>
                </div>
              `})}
          </div>
        `}
    `}_renderSkeleton(){return B`
      <div class="skeleton-header">
        <div class="skeleton-icon"></div>
        <div class="skeleton-meta">
          <div class="skeleton-bar title"></div>
          <div class="skeleton-bar detail"></div>
        </div>
      </div>
      <div class="skeleton-tracks">
        ${Array(6).fill(0).map(()=>B`<div class="skeleton-track"></div>`)}
      </div>
    `}_playAll(){this.dispatchEvent(new CustomEvent("volumio-playlist-play",{detail:{name:this.playlistName},bubbles:!0,composed:!0}))}_enqueueAll(){this.dispatchEvent(new CustomEvent("volumio-playlist-enqueue",{detail:{name:this.playlistName},bubbles:!0,composed:!0}))}_deletePlaylist(){this._confirmDelete=!1,this.dispatchEvent(new CustomEvent("volumio-playlist-delete",{detail:{name:this.playlistName},bubbles:!0,composed:!0}))}_onTrackClick(t){t.stopPropagation(),this.dispatchEvent(new CustomEvent("volumio-track-click",{detail:t.detail,bubbles:!0,composed:!0}))}_onRemoveTrack(t,e){t.stopPropagation(),this.dispatchEvent(new CustomEvent("volumio-playlist-remove-track",{detail:{playlistName:this.playlistName,uri:e.uri,service:e.service||""},bubbles:!0,composed:!0}))}});const Lo={mpd:"Local",qobuz:"Qobuz",tidal:"TIDAL",spotify:"Spotify",spop:"Spotify",webradio:"Radio",pandora:"Pandora",youtube:"YouTube",youtube2:"YouTube",ytmusic:"YouTube Music"};customElements.define("volumio-favorites-view",class extends rt{static get properties(){return{items:{type:Array},loading:{type:Boolean},currentUri:{type:String,attribute:"current-uri"},volumioUrl:{type:String,attribute:"volumio-url"},configEntryId:{type:String,attribute:"config-entry-id"}}}static get styles(){return a`
      :host {
        display: block;
        padding: var(--volumio-space-lg, 24px);
      }

      .header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        margin-bottom: var(--volumio-space-lg, 24px);
      }

      .title {
        font-size: 24px;
        font-weight: 700;
        color: var(--primary-text-color);
      }

      .count {
        font-size: 14px;
        color: var(--secondary-text-color);
        margin-left: 12px;
      }

      /* ── Favorites list ────────────── */
      .favorites-list {
        border: 1px solid var(--divider-color, rgba(255, 255, 255, 0.06));
        border-radius: 8px;
        overflow: hidden;
      }

      .fav-item {
        display: flex;
        align-items: center;
        gap: 12px;
        padding: 8px 16px;
        cursor: pointer;
        transition: background 0.1s;
        border-bottom: 1px solid var(--divider-color, rgba(255, 255, 255, 0.04));
      }

      .fav-item:last-child {
        border-bottom: none;
      }

      .fav-item:hover {
        background: var(--divider-color, rgba(255, 255, 255, 0.06));
      }

      .fav-item.playing {
        border-left: 3px solid var(--primary-color, #03a9f4);
      }

      .fav-item.playing .fav-title {
        color: var(--primary-color, #03a9f4);
      }

      .fav-art {
        width: 44px;
        height: 44px;
        border-radius: 4px;
        overflow: hidden;
        flex-shrink: 0;
        background: var(--card-background-color, #2a2a2a);
        display: flex;
        align-items: center;
        justify-content: center;
      }

      .fav-art img {
        width: 100%;
        height: 100%;
        object-fit: cover;
      }

      .fav-art litgui-icon {
        --mdc-icon-size: 20px;
        color: var(--secondary-text-color);
        opacity: 0.4;
      }

      .fav-art:empty::after {
        content: "";
        display: block;
        width: 20px;
        height: 20px;
        background: var(--secondary-text-color);
        opacity: 0.4;
        mask-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M12 3v10.55c-.59-.34-1.27-.55-2-.55-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4V7h4V3h-6z'/%3E%3C/svg%3E");
        -webkit-mask-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M12 3v10.55c-.59-.34-1.27-.55-2-.55-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4V7h4V3h-6z'/%3E%3C/svg%3E");
        mask-size: contain;
        -webkit-mask-size: contain;
      }

      .fav-info {
        flex: 1;
        min-width: 0;
      }

      .fav-title {
        font-size: 14px;
        font-weight: 500;
        color: var(--primary-text-color);
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }

      .fav-meta {
        font-size: 13px;
        color: var(--secondary-text-color);
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        margin-top: 2px;
      }

      .fav-service {
        font-size: 11px;
        color: var(--secondary-text-color);
        opacity: 0.6;
        text-transform: capitalize;
        flex-shrink: 0;
      }

      .fav-context {
        width: 32px;
        height: 32px;
        border-radius: 50%;
        border: none;
        background: transparent;
        color: var(--secondary-text-color);
        cursor: pointer;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 0;
        opacity: 0;
        transition: opacity 0.1s;
        flex-shrink: 0;
      }

      .fav-item:hover .fav-context {
        opacity: 1;
      }

      .fav-context:hover {
        background: var(--divider-color, rgba(255, 255, 255, 0.08));
        color: var(--primary-text-color);
      }

      .fav-context litgui-icon {
        --mdc-icon-size: 18px;
      }

      /* ── Empty state ───────────────── */
      .empty-state {
        text-align: center;
        padding: 64px 24px;
        color: var(--secondary-text-color);
      }

      .empty-state litgui-icon {
        --mdc-icon-size: 48px;
        opacity: 0.3;
        margin-bottom: 16px;
      }

      .empty-state .empty-title {
        font-size: 18px;
        font-weight: 600;
        color: var(--primary-text-color);
        margin-bottom: 8px;
      }

      .empty-state .empty-desc {
        font-size: 14px;
        max-width: 360px;
        margin: 0 auto;
        line-height: 1.5;
      }

      /* ── Loading ───────────────────── */
      @keyframes shimmer {
        0% { opacity: 0.3; }
        50% { opacity: 0.15; }
        100% { opacity: 0.3; }
      }

      .skeleton-item {
        display: flex;
        align-items: center;
        gap: 12px;
        padding: 8px 16px;
      }

      .skeleton-art {
        width: 44px;
        height: 44px;
        border-radius: 4px;
        background: var(--secondary-text-color, #888);
        animation: shimmer 1.4s ease-in-out infinite;
        flex-shrink: 0;
      }

      .skeleton-lines {
        flex: 1;
        display: flex;
        flex-direction: column;
        gap: 6px;
      }

      .skeleton-bar {
        height: 14px;
        border-radius: 4px;
        background: var(--secondary-text-color, #888);
        animation: shimmer 1.4s ease-in-out infinite;
      }

      .skeleton-bar.wide { width: 55%; }
      .skeleton-bar.narrow { width: 35%; }
    `}constructor(){super(),this.items=[],this.loading=!1,this.currentUri="",this.volumioUrl=""}render(){return this.loading?this._renderSkeleton():B`
      <div class="header">
        <div>
          <span class="title">Favorites</span>
          ${this.items.length>0?B`<span class="count">${this.items.length} item${1!==this.items.length?"s":""}</span>`:""}
        </div>
      </div>

      ${0===this.items.length?B`
          <div class="empty-state">
            <litgui-icon icon="mdi:heart-outline"></litgui-icon>
            <div class="empty-title">No favorites yet</div>
            <div class="empty-desc">Tap the heart icon on any track, album, or artist to add it here.</div>
          </div>
        `:B`
          <div class="favorites-list">
            ${this.items.map(t=>{const e=xt(t.albumart,this.volumioUrl,this.configEntryId),i=t.uri===this.currentUri,s=[t.artist,t.album].filter(Boolean).join(" — ");return B`
                <div
                  class="fav-item ${i?"playing":""}"
                  @click=${()=>this._onItemClick(t)}
                  @contextmenu=${e=>this._onContextMenu(e,t)}
                >
                  <div class="fav-art">
                    ${e?B`<img src="${e}" alt="" loading="lazy" @error=${t=>{t.target.remove()}} />`:B`<litgui-icon icon="mdi:music-note"></litgui-icon>`}
                  </div>
                  <div class="fav-info">
                    <div class="fav-title">${t.title||"—"}</div>
                    ${s?B`<div class="fav-meta">${s}</div>`:""}
                  </div>
                  <span class="fav-service">${o=t.service,o?Lo[o]||o.charAt(0).toUpperCase()+o.slice(1):""}</span>
                  <button
                    class="fav-context"
                    @click=${e=>this._onDotsClick(e,t)}
                    title="More actions"
                  >
                    <litgui-icon icon="mdi:dots-vertical"></litgui-icon>
                  </button>
                </div>
              `;var o})}
          </div>
        `}
    `}_renderSkeleton(){return B`
      <div class="header">
        <span class="title">Favorites</span>
      </div>
      <div class="favorites-list">
        ${Array(5).fill(0).map(()=>B`
          <div class="skeleton-item">
            <div class="skeleton-art"></div>
            <div class="skeleton-lines">
              <div class="skeleton-bar wide"></div>
              <div class="skeleton-bar narrow"></div>
            </div>
          </div>
        `)}
      </div>
    `}_onItemClick(t){this.dispatchEvent(new CustomEvent("volumio-track-click",{detail:{uri:t.uri,title:t.title||"",artist:t.artist||"",album:t.album||"",albumart:t.albumart||"",service:t.service||"",type:t.type||"song"},bubbles:!0,composed:!0}))}_onDotsClick(t,e){t.stopPropagation(),t.preventDefault();const i=t.currentTarget.getBoundingClientRect();this._fireContextMenu(i.right,i.bottom,e)}_onContextMenu(t,e){t.preventDefault(),t.stopPropagation(),this._fireContextMenu(t.clientX,t.clientY,e)}_fireContextMenu(t,e,i){this.dispatchEvent(new CustomEvent("volumio-context-menu",{detail:{uri:i.uri,title:i.title||"",artist:i.artist||"",album:i.album||"",albumart:i.albumart||"",service:i.service||"",type:i.type||"song",x:t,y:e,context:"favorite"},bubbles:!0,composed:!0}))}});customElements.define("volumio-history-view",class extends rt{static get properties(){return{history:{type:Array},currentUri:{type:String,attribute:"current-uri"},volumioUrl:{type:String,attribute:"volumio-url"},configEntryId:{type:String,attribute:"config-entry-id"}}}static get styles(){return a`
      :host {
        display: block;
        padding: var(--volumio-space-lg, 24px);
      }

      .header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        margin-bottom: var(--volumio-space-lg, 24px);
      }

      .title {
        font-size: 24px;
        font-weight: 700;
        color: var(--primary-text-color);
      }

      .count {
        font-size: 14px;
        color: var(--secondary-text-color);
        margin-left: 12px;
      }

      .clear-btn {
        padding: 8px 20px;
        border-radius: 20px;
        border: 1px solid var(--divider-color, rgba(255, 255, 255, 0.12));
        background: transparent;
        color: var(--secondary-text-color);
        font-size: 14px;
        cursor: pointer;
        display: flex;
        align-items: center;
        gap: 6px;
        transition: background 0.15s, color 0.15s;
      }

      .clear-btn:hover {
        background: var(--divider-color, rgba(255, 255, 255, 0.08));
        color: var(--primary-text-color);
      }

      .clear-btn litgui-icon {
        --mdc-icon-size: 16px;
      }

      /* ── Date groups ───────────────── */
      .date-group {
        margin-bottom: var(--volumio-space-lg, 24px);
      }

      .date-label {
        font-size: 13px;
        font-weight: 600;
        color: var(--secondary-text-color);
        padding: 0 0 8px 0;
        border-bottom: 1px solid var(--divider-color, rgba(255, 255, 255, 0.06));
        margin-bottom: 4px;
      }

      /* ── History items ─────────────── */
      .history-item {
        display: flex;
        align-items: center;
        gap: 12px;
        padding: 8px 16px;
        cursor: pointer;
        transition: background 0.1s;
        border-radius: 6px;
      }

      .history-item:hover {
        background: var(--divider-color, rgba(255, 255, 255, 0.06));
      }

      .history-item.playing {
        border-left: 3px solid var(--primary-color, #03a9f4);
      }

      .history-item.playing .hi-title {
        color: var(--primary-color, #03a9f4);
      }

      .hi-art {
        width: 40px;
        height: 40px;
        border-radius: 4px;
        overflow: hidden;
        flex-shrink: 0;
        background: var(--card-background-color, #2a2a2a);
        display: flex;
        align-items: center;
        justify-content: center;
      }

      .hi-art img {
        width: 100%;
        height: 100%;
        object-fit: cover;
      }

      .hi-art:empty::after {
        content: "";
        display: block;
        width: 18px;
        height: 18px;
        background: var(--secondary-text-color);
        opacity: 0.4;
        mask-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M12 3v10.55c-.59-.34-1.27-.55-2-.55-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4V7h4V3h-6z'/%3E%3C/svg%3E");
        -webkit-mask-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M12 3v10.55c-.59-.34-1.27-.55-2-.55-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4V7h4V3h-6z'/%3E%3C/svg%3E");
        mask-size: contain;
        -webkit-mask-size: contain;
      }

      .hi-art litgui-icon {
        --mdc-icon-size: 18px;
        color: var(--secondary-text-color);
        opacity: 0.4;
      }

      .hi-info {
        flex: 1;
        min-width: 0;
      }

      .hi-title {
        font-size: 14px;
        font-weight: 500;
        color: var(--primary-text-color);
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }

      .hi-meta {
        font-size: 13px;
        color: var(--secondary-text-color);
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        margin-top: 1px;
      }

      .hi-time {
        font-size: 12px;
        color: var(--secondary-text-color);
        opacity: 0.6;
        flex-shrink: 0;
        font-variant-numeric: tabular-nums;
      }

      .hi-context {
        width: 32px;
        height: 32px;
        border-radius: 50%;
        border: none;
        background: transparent;
        color: var(--secondary-text-color);
        cursor: pointer;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 0;
        opacity: 0;
        transition: opacity 0.1s;
        flex-shrink: 0;
      }

      .history-item:hover .hi-context {
        opacity: 1;
      }

      .hi-context:hover {
        background: var(--divider-color, rgba(255, 255, 255, 0.08));
        color: var(--primary-text-color);
      }

      .hi-context litgui-icon {
        --mdc-icon-size: 18px;
      }

      /* ── Empty state ───────────────── */
      .empty-state {
        text-align: center;
        padding: 64px 24px;
        color: var(--secondary-text-color);
      }

      .empty-state litgui-icon {
        --mdc-icon-size: 48px;
        opacity: 0.3;
        margin-bottom: 16px;
      }

      .empty-state .empty-title {
        font-size: 18px;
        font-weight: 600;
        color: var(--primary-text-color);
        margin-bottom: 8px;
      }

      .empty-state .empty-desc {
        font-size: 14px;
      }
    `}constructor(){super(),this.history=[],this.currentUri="",this.volumioUrl=""}render(){if(0===this.history.length)return B`
        <div class="header">
          <span class="title">History</span>
        </div>
        <div class="empty-state">
          <litgui-icon icon="mdi:history"></litgui-icon>
          <div class="empty-title">No listening history yet</div>
          <div class="empty-desc">Play some music!</div>
        </div>
      `;const t=this._groupByDate(this.history);return B`
      <div class="header">
        <div>
          <span class="title">History</span>
          <span class="count">${this.history.length} track${1!==this.history.length?"s":""}</span>
        </div>
        <button class="clear-btn" @click=${this._onClear}>
          <litgui-icon icon="mdi:delete-outline"></litgui-icon> Clear History
        </button>
      </div>

      ${t.map(t=>B`
        <div class="date-group">
          <div class="date-label">${t.label}</div>
          ${t.items.map(t=>{const e=xt(t.albumart,this.volumioUrl,this.configEntryId),i=t.uri===this.currentUri,s=[t.artist,t.album].filter(Boolean).join(" — "),o=this._formatTime(t.timestamp);return B`
              <div
                class="history-item ${i?"playing":""}"
                @click=${()=>this._onItemClick(t)}
                @contextmenu=${e=>this._onContextMenu(e,t)}
              >
                <div class="hi-art">
                  ${e?B`<img src="${e}" alt="" loading="lazy" @error=${t=>{t.target.remove()}} />`:B`<litgui-icon icon="mdi:music-note"></litgui-icon>`}
                </div>
                <div class="hi-info">
                  <div class="hi-title">${t.title||"—"}</div>
                  ${s?B`<div class="hi-meta">${s}</div>`:""}
                </div>
                <span class="hi-time">${o}</span>
                <button
                  class="hi-context"
                  @click=${e=>this._onDotsClick(e,t)}
                  title="More actions"
                >
                  <litgui-icon icon="mdi:dots-vertical"></litgui-icon>
                </button>
              </div>
            `})}
        </div>
      `)}
    `}_groupByDate(t){const e=new Map,i=new Date,s=i.toDateString(),o=new Date(i);o.setDate(o.getDate()-1);const a=o.toDateString();for(const i of t){const t=new Date(i.timestamp),o=t.toDateString();let r;r=o===s?"Today":o===a?"Yesterday":t.toLocaleDateString(void 0,{weekday:"long",month:"short",day:"numeric"}),e.has(r)||e.set(r,[]),e.get(r).push(i)}return Array.from(e.entries()).map(([t,e])=>({label:t,items:e}))}_formatTime(t){return new Date(t).toLocaleTimeString(void 0,{hour:"numeric",minute:"2-digit"})}_onItemClick(t){this.dispatchEvent(new CustomEvent("volumio-track-click",{detail:{uri:t.uri,title:t.title||"",artist:t.artist||"",album:t.album||"",albumart:t.albumart||"",service:t.service||"",type:"song"},bubbles:!0,composed:!0}))}_onClear(){this.dispatchEvent(new CustomEvent("volumio-history-clear",{bubbles:!0,composed:!0}))}_onDotsClick(t,e){t.stopPropagation(),t.preventDefault();const i=t.currentTarget.getBoundingClientRect();this._fireContextMenu(i.right,i.bottom,e)}_onContextMenu(t,e){t.preventDefault(),t.stopPropagation(),this._fireContextMenu(t.clientX,t.clientY,e)}_fireContextMenu(t,e,i){this.dispatchEvent(new CustomEvent("volumio-context-menu",{detail:{uri:i.uri,title:i.title||"",artist:i.artist||"",album:i.album||"",albumart:i.albumart||"",service:i.service||"",type:"song",x:t,y:e,context:"history"},bubbles:!0,composed:!0}))}});class Po{constructor(){this.code="",this.origin=void 0}static originOf(t){return t&&"string"==typeof t.origin?t.origin:void 0}clear(){this.code="",this.origin=void 0}input(t,e){const i=!this.code.trim();this.code=t,this.code.trim()?i&&(this.origin=Po.originOf(e)):this.origin=void 0}observe(t){const e=Po.originOf(t);return!(!this.code.trim()||void 0===e||void 0===this.origin||e===this.origin)&&(this.clear(),!0)}needsConfirmation(t){return!!this.code.trim()&&void 0===this.origin&&void 0!==Po.originOf(t)}confirm(t){this.needsConfirmation(t)&&(this.origin=Po.originOf(t))}canSubmit(){return!!this.code.trim()&&void 0!==this.origin}submit(){return this.canSubmit()?{code:this.code,origin:this.origin}:null}}const qo='Choose another interface under "Switch active interface" above, and switch back afterwards.',Eo=["asking","connecting","ok","offline"];customElements.define("volumio-settings-panel",class extends rt{static get properties(){return{clickAction:{type:String,attribute:"click-action"},queueThumbnails:{type:Boolean,attribute:"queue-thumbnails"},browseViewMode:{type:String,attribute:"browse-view-mode"},aboutInfo:{type:Object},standalone:{type:Boolean},uiPort:{type:String,attribute:"ui-port"},cloudStatus:{type:Object},cloudPairPending:{type:Boolean},cloudPairError:{type:String},aiSources:{type:Array},aiSourcesLink:{type:Object},aiSourcesBusy:{type:Boolean},aiHome:{attribute:!1},novaOffered:{type:Boolean},home:{type:Object},pin:{attribute:!1},pinRevision:{type:Number},_pinStep:{state:!0},_pinBusy:{state:!0},_pinSays:{state:!0},_homeSure:{state:!0},_removeAsked:{state:!0},_otherAccount:{state:!0},_homeGone:{state:!0}}}static get styles(){return a`
      :host {
        display: block;
        padding: var(--volumio-space-lg, 24px);
        max-width: 640px;
      }

      .header {
        margin-bottom: var(--volumio-space-xl, 32px);
      }

      .title {
        font-size: 24px;
        font-weight: 700;
        color: var(--primary-text-color);
      }

      /* ── Sections ──────────────────── */
      .section {
        margin-bottom: var(--volumio-space-xl, 32px);
      }

      .section-title {
        font-size: 13px;
        font-weight: 600;
        text-transform: uppercase;
        letter-spacing: 0.5px;
        color: var(--secondary-text-color);
        padding-bottom: 8px;
        border-bottom: 1px solid var(--divider-color, rgba(255, 255, 255, 0.06));
        margin-bottom: var(--volumio-space-md, 16px);
      }

      /* ── Setting row ───────────────── */
      .setting-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 12px 0;
        gap: 16px;
      }

      .setting-row + .setting-row {
        border-top: 1px solid var(--divider-color, rgba(255, 255, 255, 0.04));
      }

      .setting-info {
        flex: 1;
        min-width: 0;
      }

      .setting-label {
        font-size: 15px;
        color: var(--primary-text-color);
        font-weight: 500;
      }

      .setting-desc {
        font-size: 13px;
        color: var(--secondary-text-color);
        margin-top: 2px;
        line-height: 1.4;
      }

      /* ── Toggle switch ─────────────── */
      .toggle {
        position: relative;
        width: 44px;
        height: 24px;
        flex-shrink: 0;
      }

      .toggle input {
        opacity: 0;
        width: 0;
        height: 0;
        position: absolute;
      }

      .toggle-track {
        position: absolute;
        inset: 0;
        border-radius: 12px;
        background: var(--divider-color, rgba(255, 255, 255, 0.2));
        cursor: pointer;
        transition: background 0.2s;
      }

      .toggle input:checked + .toggle-track {
        background: var(--primary-color, #03a9f4);
      }

      .toggle-track::after {
        content: "";
        position: absolute;
        width: 18px;
        height: 18px;
        border-radius: 50%;
        background: #fff;
        top: 3px;
        left: 3px;
        transition: transform 0.2s;
        box-shadow: 0 1px 3px rgba(0, 0, 0, 0.3);
      }

      .toggle input:disabled + .toggle-track {
        opacity: 0.5;
        cursor: default;
      }

      .toggle input:checked + .toggle-track::after {
        transform: translateX(20px);
      }

      /* ── Segmented control ─────────── */
      .segmented {
        display: flex;
        border: 1px solid var(--divider-color, rgba(255, 255, 255, 0.12));
        border-radius: 8px;
        overflow: hidden;
        flex-shrink: 0;
      }

      .seg-btn {
        padding: 6px 16px;
        border: none;
        background: transparent;
        color: var(--secondary-text-color);
        font-size: 13px;
        font-weight: 500;
        cursor: pointer;
        transition: background 0.15s, color 0.15s;
      }

      .seg-btn + .seg-btn {
        border-left: 1px solid var(--divider-color, rgba(255, 255, 255, 0.12));
      }

      .seg-btn.active {
        background: var(--primary-color, #03a9f4);
        color: #fff;
      }

      .seg-btn:hover:not(.active) {
        background: var(--divider-color, rgba(255, 255, 255, 0.08));
        color: var(--primary-text-color);
      }

      /* ── About section ─────────────── */
      .about-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 8px 0;
      }

      .about-row + .about-row {
        border-top: 1px solid var(--divider-color, rgba(255, 255, 255, 0.04));
      }

      .about-key {
        font-size: 14px;
        color: var(--secondary-text-color);
      }

      .about-value {
        font-size: 14px;
        color: var(--primary-text-color);
        font-weight: 500;
        text-align: right;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        max-width: 60%;
      }

      /* ── Volumio System links ──────── */
      .volumio-link-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 12px 0;
        text-decoration: none;
        color: var(--primary-text-color);
        cursor: pointer;
        border-bottom: 1px solid var(--divider-color, rgba(255, 255, 255, 0.04));
        transition: color 0.15s;
      }

      .volumio-link-row:last-child {
        border-bottom: none;
      }

      .volumio-link-row:hover {
        color: var(--primary-color);
      }

      .volumio-link-row .link-icon {
        --mdc-icon-size: 18px;
        opacity: 0.6;
        transition: opacity 0.15s;
      }

      .volumio-link-row:hover .link-icon {
        opacity: 1;
      }

      /* ── About attribution ─────────── */
      .about-attribution {
        display: flex;
        align-items: center;
        gap: 12px;
        padding-top: 12px;
        margin-top: 4px;
        border-top: 1px solid var(--divider-color, rgba(255, 255, 255, 0.04));
        color: var(--secondary-text-color);
        line-height: 1.4;
      }

      .about-attribution .brand-mark {
        width: 36px;
        height: 36px;
        flex-shrink: 0;
      }

      .about-attribution .brand-mark svg {
        width: 100%;
        height: 100%;
        display: block;
      }

      .about-attribution .brand-text {
        display: flex;
        flex-direction: column;
        gap: 2px;
      }

      .about-attribution .brand-name {
        font-size: 14px;
        color: var(--primary-text-color);
      }

      .about-attribution .brand-meta {
        font-size: 12px;
        opacity: 0.7;
      }

      .about-attribution a {
        color: inherit;
        text-decoration: none;
        opacity: 0.85;
        transition: opacity 0.15s;
      }

      .about-attribution a:hover {
        opacity: 1;
        text-decoration: underline;
      }

      .about-sep {
        margin: 0 6px;
        opacity: 0.4;
      }

      /* ── UI switcher dropdown ──────── */
      .ui-switch-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 12px 0;
        gap: 16px;
      }
      .ui-switch-select {
        flex-shrink: 0;
        padding: 8px 12px;
        border-radius: 8px;
        border: 1px solid var(--divider-color, rgba(255, 255, 255, 0.12));
        background: var(--card-background-color, #1e1e1e);
        color: var(--primary-text-color);
        font-size: 14px;
        cursor: pointer;
        min-width: 160px;
      }
      .ui-switch-select:focus {
        outline: none;
        border-color: var(--primary-color, #03a9f4);
      }

      /* ── Cloud pairing ─────────────── */
      .pair-input {
        flex: 1;
        min-width: 0;
        padding: 8px 12px;
        border-radius: 8px;
        border: 1px solid var(--divider-color, rgba(255, 255, 255, 0.12));
        background: var(--card-background-color, #1e1e1e);
        color: var(--primary-text-color);
        font-size: 14px;
      }
      .pair-input:focus {
        outline: none;
        border-color: var(--primary-color, #03a9f4);
      }
      .btn {
        padding: 6px 16px;
        border: none;
        border-radius: 8px;
        background: var(--primary-color, #03a9f4);
        color: #fff;
        font-size: 13px;
        font-weight: 500;
        cursor: pointer;
        flex-shrink: 0;
        transition: background 0.15s, color 0.15s, opacity 0.15s;
      }
      .btn.plain {
        background: var(--divider-color, rgba(255, 255, 255, 0.12));
        color: var(--primary-text-color);
      }
      .home-buttons {
        justify-content: flex-start;
        gap: 8px;
      }
      .home .setting-desc + .setting-desc {
        margin-top: 8px;
      }
      .btn:disabled {
        opacity: 0.4;
        cursor: default;
      }
      .pair-error {
        font-size: 12px;
        color: var(--error-color, #f44336);
        margin-top: 4px;
        line-height: 1.4;
      }
      .pin-form {
        display: grid;
        gap: 8px;
        max-width: 280px;
        padding: 12px 0;
      }
      .pin-form .pair-input {
        font-size: 16px;
        -webkit-text-security: disc; /* not type=password: on plain http the browser warns */
      }
      .pin-address {
        color: var(--primary-text-color);
        overflow-wrap: anywhere;
        user-select: all;
      }
      .status-dot {
        display: inline-block;
        width: 10px;
        height: 10px;
        border-radius: 50%;
        margin-right: 8px;
        flex-shrink: 0;
        vertical-align: middle;
      }
      .dot-grey {
        background: var(--secondary-text-color, #999);
      }
      .dot-green {
        background: #4caf50;
      }
      .dot-amber {
        background: var(--primary-color, #EF9F27);
      }
      .dot-red {
        background: var(--error-color, #f44336);
      }
      .home-buttons .btn { /* (a link and a button side by side) */
        font-family: inherit;
        line-height: 20px;
        text-decoration: none;
      }
      .linked-id {
        overflow-wrap: anywhere;
        user-select: text;
      }
      .more-line {
        display: block;
        padding: 8px 0;
        border: none;
        background: none;
        color: var(--secondary-text-color);
        font: inherit;
        font-size: 13px;
        text-align: left;
        cursor: pointer;
      }
      .more-line::before {
        content: "\\203A";
        display: inline-block;
        width: 14px;
        transition: transform 0.15s;
      }
      summary.more-line {
        list-style: none;
      }
      summary.more-line::-webkit-details-marker {
        display: none;
      }
      .more-line[aria-expanded="true"]::before, details[open] > .more-line::before {
        transform: rotate(90deg) translateX(-1px);
        transform-origin: 4px 60%;
      }
      .more-line:focus-visible, .btn:focus-visible {
        outline: 2px solid var(--primary-color, #EF9F27);
        outline-offset: 2px;
      }
      .cloud-link {
        color: var(--primary-color, #EF9F27);
        text-decoration: none;
      }
      .cloud-link:hover {
        text-decoration: underline;
      }
    `}constructor(){super(),this.clickAction="play_now",this.queueThumbnails=!0,this.browseViewMode="grid",this.aboutInfo={},this.standalone=!1,this.uiPort="",this.cloudStatus=null,this._pairDraft=new Po,this.cloudPairPending=!1,this.cloudPairError="",this.aiSources=null,this.aiSourcesLink=null,this.aiSourcesBusy=!1,this.aiHome=null,this.novaOffered=!1,this.home=null,this.pin=null,this._pinStep="",this._pinBusy=!1,this._pinSays="",this._homeSure=!1,this._homeGone="",this._removeAsked=!1,this._otherAccount=!1}render(){return B`
      <div class="header">
        <span class="title">Settings</span>
      </div>

      <div class="section">
        <div class="section-title">Behavior</div>

        <div class="setting-row">
          <div class="setting-info">
            <div class="setting-label">Default click action</div>
          </div>
          <div class="segmented">
            <button
              class="seg-btn ${"play_now"===this.clickAction?"active":""}"
              @click=${()=>this._onChange("clickAction","play_now")}
            >Play Now</button>
            <button
              class="seg-btn ${"add_to_queue"===this.clickAction?"active":""}"
              @click=${()=>this._onChange("clickAction","add_to_queue")}
            >Add to Queue</button>
          </div>
        </div>
      </div>

      <div class="section">
        <div class="section-title">Appearance</div>

        <div class="setting-row">
          <div class="setting-info">
            <div class="setting-label">Queue thumbnails</div>
            <div class="setting-desc">Show album art in the queue panel</div>
          </div>
          <label class="toggle">
            <input
              type="checkbox"
              .checked=${this.queueThumbnails}
              @change=${t=>this._onChange("queueThumbnails",t.target.checked)}
            />
            <span class="toggle-track"></span>
          </label>
        </div>

        <div class="setting-row">
          <div class="setting-info">
            <div class="setting-label">Browse view</div>
          </div>
          <div class="segmented">
            <button
              class="seg-btn ${"grid"===this.browseViewMode?"active":""}"
              @click=${()=>this._onChange("browseViewMode","grid")}
            >Grid</button>
            <button
              class="seg-btn ${"list"===this.browseViewMode?"active":""}"
              @click=${()=>this._onChange("browseViewMode","list")}
            >List</button>
          </div>
        </div>
      </div>

      ${this._renderAiSources()}

      ${this.standalone?B`
        <div class="section">
          <div class="section-title">User Interface</div>
          <div class="ui-switch-row">
            <div class="setting-info">
              <div class="setting-label">Switch active interface</div>
              <div class="setting-desc">The page reloads.</div>
            </div>
            <select class="ui-switch-select" @change=${this._onUiSwitch}>
              <option value="" selected disabled>Switch to…</option>
              <option value="litgui">LitGUI</option>
              <option value="manifest">Manifest</option>
              <option value="contemporary">Contemporary</option>
              <option value="classic">Classic</option>
              ${this.novaOffered?B`<option value="nova">Nova</option>`:""}
            </select>
          </div>
        </div>
      `:""}

      ${this.standalone?B`
        <div class="section">
          <div class="section-title">Cloud</div>
          <div class="setting-row">
            <div class="setting-info">
              <div class="setting-label"><span class="status-dot ${this._cloudDotClass()}"></span>Remote access</div>
              ${Ci(this.cloudStatus)?this._renderLinked():B`
                <div class="setting-desc">${this._cloudStateLabel()}</div>
                ${this._renderDashboardLink()}`}
            </div>
          </div>
          ${this._waitsForCode()&&this._framed()?B`
            <div class="setting-desc pair-framed"><a class="cloud-link" href=${window.location.href} target="_blank" rel="noopener noreferrer">Open LitGUI in its own tab</a> to enter the code.</div>
          `:this._waitsForCode()&&!1===this.cloudStatus.linkOpen?B`
            <div class="setting-desc link-closed">Linking is off. <a class="cloud-link" href="${this.aboutInfo.volumioUrl||""}/plugin/user_interface-litgui" target="_blank" rel="noopener noreferrer">Allow it in Volumio</a>, then enter your pairing code here.</div>
            <details>
              <summary class="more-line">Volumio doesn't open?</summary>
              <div class="setting-desc">${qo}</div>
            </details>
          `:this._waitsForCode()?B`
            <div class="setting-row">
              <input
                class="pair-input"
                type="text"
                placeholder="Pairing code"
                .value=${this._pairDraft.code}
                @input=${this._onPairInput}
              />
              <button
                class="btn"
                ?disabled=${this.cloudPairPending||!Li(this.cloudStatus)||!(this._pairDraft.canSubmit()||this._pairDraft.needsConfirmation(this.cloudStatus))}
                @click=${this._onPairClick}
              >${this._pairDraft.needsConfirmation(this.cloudStatus)?this._pairConfirmLabel():"Pair"}</button>
            </div>
            ${this._pairDraft.needsConfirmation(this.cloudStatus)?B`
              <div class="setting-desc">Pair only if this code came from your own dashboard.</div>
            `:Ti(this.cloudStatus)?B`
              <div class="setting-desc pair-blocked">${Ti(this.cloudStatus)}</div>
            `:""}
            ${this.cloudPairError?B`
              <div class="pair-error">${this.cloudPairError}</div>
            `:""}
          `:""}
        </div>
      `:""}

      ${this._renderHome()}
      ${this._renderPin()}

      ${this.aboutInfo.volumioUrl&&this.standalone&&"7777"===this.uiPort?B`
        <div class="section">
          <div class="section-title">Volumio System</div>
          <a class="volumio-link-row" href="${this.aboutInfo.volumioUrl}/plugin/miscellanea-my_music" target="_blank" rel="noopener noreferrer">
            <span>Sources</span>
            <litgui-icon class="link-icon" icon="mdi:open-in-new"></litgui-icon>
          </a>
          <a class="volumio-link-row" href="${this.aboutInfo.volumioUrl}/plugin/audio_interface-alsa_controller" target="_blank" rel="noopener noreferrer">
            <span>Playback Options</span>
            <litgui-icon class="link-icon" icon="mdi:open-in-new"></litgui-icon>
          </a>
          <a class="volumio-link-row" href="${this.aboutInfo.volumioUrl}/plugin/system_controller-network" target="_blank" rel="noopener noreferrer">
            <span>Network</span>
            <litgui-icon class="link-icon" icon="mdi:open-in-new"></litgui-icon>
          </a>
          <a class="volumio-link-row" href="${this.aboutInfo.volumioUrl}/plugin-manager" target="_blank" rel="noopener noreferrer">
            <span>Plugins</span>
            <litgui-icon class="link-icon" icon="mdi:open-in-new"></litgui-icon>
          </a>
          <a class="volumio-link-row" href="${this.aboutInfo.volumioUrl}/plugin/system_controller-system" target="_blank" rel="noopener noreferrer">
            <span>System</span>
            <litgui-icon class="link-icon" icon="mdi:open-in-new"></litgui-icon>
          </a>
        </div>
      `:""}

      <div class="section">
        <div class="section-title">About</div>
        ${this.aboutInfo.volumioUrl?B`
          <div class="about-row">
            <span class="about-key">Volumio URL</span>
            <span class="about-value">${this.aboutInfo.volumioUrl}</span>
          </div>
        `:""}
        ${this.aboutInfo.entityId?B`
          <div class="about-row">
            <span class="about-key">Entity</span>
            <span class="about-value">${this.aboutInfo.entityId}</span>
          </div>
        `:""}
        <div class="about-attribution">
          <div class="brand-mark">${ms('<svg xmlns="http://www.w3.org/2000/svg" viewBox="2 8 36 34" width="200" height="200">\n  <path d="M12 18 L5 28 L12 38" stroke="#1A1A1A" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" fill="none"/>\n  <path d="M28 38 L35 28 L28 18" stroke="#1A1A1A" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" fill="none"/>\n  <path d="M20 30 C20 30 15 20 15 16 C15 12 17 10 20 10 C23 10 25 12 25 16 C25 20 20 30 20 30Z" fill="#EF9F27" opacity="0.9"/>\n  <path d="M20 26 C20 26 17 20 17 18 C17 15 18 14 20 14 C22 14 23 15 23 18 C23 20 20 26 20 26Z" fill="#F5C475"/>\n</svg>')}</div>
          <div class="brand-text">
            <div class="brand-name">LitGUI for Volumio</div>
            <div class="brand-meta">
              v${this.aboutInfo.version||"unknown"}<span class="about-sep">·</span><a href="https://litgui.com" target="_blank" rel="noopener noreferrer">litgui.com</a>
            </div>
          </div>
        </div>
      </div>
    `}_renderAiSources(){const t=this.aiSourcesLink;return this.aiSources||t?B`
      <div class="section ai-sources">
        <div class="section-title">AI playlists</div>
        <div class="setting-label">Sources</div>
        ${t&&!t.text?"":B`<div class="setting-desc">${t?t.text:"The music AI playlists may use. A change applies to the next playlist."}</div>`}
        ${t?.href?B`<div class="setting-desc"><a class="cloud-link" href=${t.href} target="_blank" rel="noopener noreferrer">${t.label}</a></div>`:""}
        ${(this.aiSources||[]).map(e=>B`
          <div class="setting-row">
            <div class="setting-info">
              <div class="setting-label">${e.name}</div>
              ${e.available?e.last&&!t?B`<div class="setting-desc">One source stays on</div>`:"":B`<div class="setting-desc">Not available right now</div>`}
            </div>
            ${t?B`<div class="setting-desc">${e.on?"On":"Off"}</div>`:e.available?B`<label class="toggle">
              <input
                type="checkbox"
                aria-label=${e.name}
                .checked=${So(e.on)}
                ?disabled=${this.aiSourcesBusy||e.last}
                @change=${t=>this._onAiSource(e.id,t.target.checked)}
              />
              <span class="toggle-track"></span>
            </label>`:""}
          </div>
        `)}
        ${this._renderAiHome()}
      </div>
    `:""}_renderAiHome(){if(!this.aiHome)return"";const{on:t,can:e}=this.aiHome;return B`
      <div class="setting-row">
        <div class="setting-info">
          <div class="setting-label">Allow AI on the player's own page</div>
          <div class="setting-desc">Anyone at home can then make up to ${10} playlists a day. They count toward your limit.</div>
          ${e||t?"":B`<div class="setting-desc">First open AI playlists once and agree there.</div>`}
        </div>
        <label class="toggle">
          <input
            type="checkbox"
            aria-label="Allow AI on the player's own page"
            .checked=${So(t)}
            ?disabled=${this.aiSourcesBusy||!e&&!t}
            @change=${t=>this.dispatchEvent(new CustomEvent("litgui-ai-home",{detail:{on:t.target.checked},bubbles:!0,composed:!0}))}
          />
          <span class="toggle-track"></span>
        </label>
      </div>`}_renderHome(){const t=this.home;return t&&(Eo.includes(t.link)||this._homeGone)?B`
      <div class="section home">
        <div class="section-title">Home Assistant</div>
        <div class="setting-label"><span class="status-dot ${"ok"===t.link&&t.reachable?"dot-green":Eo.includes(t.link)?"dot-amber":"dot-grey"}"></span>Devices</div>
        ${Eo.includes(t.link)?this._renderHomeState(t):""}
        ${this._homeGone&&"ok"!==t.link?B`<div class="setting-desc" role="status">${this._homeGone}</div>`:""}
      </div>
    `:""}_renderHomeState(t){const e=t=>B`<div class="setting-desc">${t}</div>`;return t.reachable?"asking"===t.link?B`
        ${e(`Home Assistant at ${t.ask.address} wants to connect.`)}
        ${e("Allow only your own Home Assistant. Everyone on your home network can then use the devices chosen there.")}
        <div class="setting-row home-buttons">
          <button class="btn" @click=${()=>this._onHome({op:"allow",ask:t.ask.id})}>Allow</button>
          <button class="btn plain" @click=${()=>this._onHome({op:"decline",ask:t.ask.id})}>Don't allow</button>
        </div>`:"connecting"===t.link?e("Connecting…"):B`
      ${e("ok"===t.link?`Connected, ${t.count} ${1===t.count?"device":"devices"}: see Home control in Zones.`:"Home Assistant isn't answering. Your music works as usual.")}
      ${"ok"===t.link&&"boolean"==typeof t.awayOn?e(this._awayText(t)):""}
      ${"ok"===t.link?B`
        <details>
          <summary class="more-line">Change this?</summary>
          ${e(`Choose the devices${"boolean"==typeof t.awayOn?", volume limits and use away from home":" and volume limits"} in Home Assistant.`)}
        </details>`:""}
      ${this._homeSure?B`
        ${e("Disconnect? The devices disappear from LitGUI. To use them again, tick “Connect again” in Home Assistant.")}
        <div class="setting-row home-buttons">
          <button class="btn" @click=${()=>this._onHome({op:"disconnect"})}>Disconnect</button>
          <button class="btn plain" @click=${()=>{this._homeSure=!1}}>Cancel</button>
        </div>`:B`
        <div class="setting-row home-buttons"><button class="btn plain" @click=${()=>{this._homeSure=!0}}>Disconnect</button></div>`}`:e("The player isn't answering.")}_awayText({awayOn:t,lastAway:e}){const i=t?"Away from home: on. Anyone signed in to your LitGUI account can use them.":"Away from home: off.";if(!e)return i;const s=new Date(Date.now()-1e3*e.ago),o=s.toDateString()===(new Date).toDateString()?{}:{month:"short",day:"numeric"};return`${i} Last used from away: ${e.name}, ${s.toLocaleString([],{...o,hour:"numeric",minute:"2-digit"})}.`}_renderPin(){if(!this.pin)return"";const{set:t}=this.pin,e=(t,e)=>B`<input class="pair-input" type="text" inputmode="numeric" maxlength="12" autocomplete="off" name=${t} placeholder=${e} aria-label=${e} />`,i=(t,e)=>B`<button class="btn plain" ?disabled=${this._pinBusy} @click=${e}>${t}</button>`,s=t=>()=>{this._pinStep=t,this._pinSays=""};return B`
      <div class="section pin">
        <div class="section-title">PIN</div>
        <div class="setting-label">${t?"LitGUI asks for a PIN":"Ask for a PIN"}</div>
        <div class="setting-desc">Volumio's own pages and app stay open.</div>
        ${this._pinStep?B`
          <form class="pin-form" @submit=${this._onPinSave}>
            ${e("pin","New PIN, 4 to 12 digits")}
            ${e("again","The same PIN again")}
            ${this.pin.address?B`<div class="setting-desc">Forgot your PIN? Visit: <span class="pin-address">http://${this.pin.address}</span></div>`:""}
            <div class="setting-row home-buttons">
              <button class="btn" ?disabled=${this._pinBusy}>${this._pinBusy?"Saving…":"Save PIN"}</button>
              <button class="btn plain" type="button" @click=${s("")}>Cancel</button>
            </div>
          </form>`:B`
          <div class="setting-row home-buttons pin-buttons">
            ${t?B`
              ${i("Change PIN",s("change"))}
              ${i("Turn off",()=>this._pinRun("The PIN is off.","off"))}
              ${i("Forget all browsers",()=>this._pinRun("","forget"))}`:i("Set PIN",s("set"))}
          </div>`}
        ${this._pinSays?B`<div class="setting-desc" role="status">${this._pinSays}</div>`:""}
      </div>
    `}_onPinSave(t){t.preventDefault();const e=t=>this.renderRoot.querySelector(`input[name="${t}"]`).value.trim();return this._pinRun("The PIN is on. LitGUI remembers this browser.",this._pinStep,e("pin"),e("again"))}async _pinRun(t,...e){if(this._pinBusy)return;this._pinBusy=!0;const i=await this.pin.run(...e);this._pinBusy=!1,!0===i&&(this._pinStep=""),this._pinSays=!0===i?t:i}_onHome(t){this._homeSure=!1,this._homeGone="",this.dispatchEvent(new CustomEvent("litgui-home",{detail:{...t,gone:()=>{this._homeGone="disconnect"!==t.op?"That request has ended. If Home Assistant asks again, it appears here.":"The player didn't answer. Please try again."}},bubbles:!0,composed:!0}))}_onAiSource(t,e){this.dispatchEvent(new CustomEvent("litgui-ai-source",{detail:{id:t,on:e},bubbles:!0,composed:!0}))}_onChange(t,e){this.dispatchEvent(new CustomEvent("volumio-setting-change",{detail:{key:t,value:e},bubbles:!0,composed:!0}))}_onUiSwitch(t){const e=t.target.value;if(!e)return;this.dispatchEvent(new CustomEvent("volumio-set-ui",{detail:{value:e,label:{litgui:"LitGUI",manifest:"Manifest",contemporary:"Contemporary",classic:"Classic",nova:"Nova"}[e]||e},bubbles:!0,composed:!0})),t.target.value=""}_cloudState(){return ki(this.cloudStatus)}_cloudStateLabel(){return Ai(this.cloudStatus)}_cloudDotClass(){return function(t){const e=ki(t),i=t&&"string"==typeof t.detail?t.detail:"";return"revoked"===e&&i.startsWith("verifying with server")||"error"===e&&"tunnel process exited"===i?"dot-amber":{running:"dot-green",starting:"dot-amber",claiming:"dot-amber","waiting-tunnel":"dot-amber",revoked:"dot-red",lapsed:"dot-red",error:"dot-red",server_mismatch:"dot-red"}[e]||"dot-grey"}(this.cloudStatus)}_renderLinked(){const{name:t,deviceId:e}=this.cloudStatus,i=Si(this.cloudStatus.apiBase),s=()=>this.dispatchEvent(new CustomEvent("volumio-cloud-recheck",{bubbles:!0,composed:!0})),o=t=>B`<a class=${t} href=${i.href} target="_blank" rel="noopener noreferrer" @click=${()=>{this._removeAsked&&s(),this._removeAsked=!1}}>Open dashboard</a>`,a="running"===this._cloudState();return B`
      <div class="setting-desc linked-as">${a?t?B`Connected as "${t}"`:"Connected":B`${this._cloudStateLabel()}${t?B` Linked as "${t}".`:""}`}</div>
      ${this._removeAsked&&i?B`
        <div role="group" aria-label="Remove this player">
          <div class="setting-desc remove-ask">Remove this player from your LitGUI account? You confirm it on your dashboard.</div>
          <div class="setting-row home-buttons">
            ${o("btn")}
            <button class="btn plain" @click=${()=>{this._removeAsked=!1}}>Cancel</button>
          </div>
        </div>
      `:i?B`
        <div class="setting-row home-buttons">
          ${o("btn plain")}
          <button class="btn plain" @click=${()=>{this._removeAsked=!0}}>Remove</button>
        </div>
      `:""}
      <button class="more-line" aria-expanded=${this._otherAccount?"true":"false"} @click=${()=>{this._otherAccount=!this._otherAccount}}>Not your account?</button>
      ${this._otherAccount?B`
        <div class="setting-desc linked-id">Player ID ${e}</div>
        <div class="setting-desc linked-hint">If it isn't on your dashboard, it's linked to someone else's account. In Volumio, under Plugins, uninstall LitGUI and install it again. Then link it to yours. Volumio doesn't open? ${qo}</div>
      `:""}
    `}_waitsForCode(){return!Ci(this.cloudStatus)&&("idle"===this._cloudState()||"error"===this._cloudState())}_framed(){return window.top!==window.self}_renderDashboardLink(){const t=Si(this.cloudStatus&&this.cloudStatus.apiBase);return t?B`
      <div class="setting-desc"><a class="cloud-link dashboard-link" href=${t.href} target="_blank" rel="noopener noreferrer">Open your LitGUI dashboard on ${t.host}</a></div>
    `:""}_pairServerHost(){const t=Si(this.cloudStatus&&this.cloudStatus.apiBase);return t?t.host:null}_pairConfirmLabel(){const t=this._pairServerHost();return t?`Pair with ${t}`:"Confirm and pair"}willUpdate(t){t.has("cloudStatus")&&this._pairDraft.observe(this.cloudStatus),t.has("cloudPairError")&&this.cloudPairError===Pi&&this._pairDraft.clear()}_onPairInput(t){const e=!this._pairDraft.code.trim();this._pairDraft.input(t.target.value,this.cloudStatus),e!==!this._pairDraft.code.trim()&&this.requestUpdate()}_onPairClick(){if(!Li(this.cloudStatus))return;this._pairDraft.confirm(this.cloudStatus);const t=this._pairDraft.submit();t&&(this.requestUpdate(),this.dispatchEvent(new CustomEvent("volumio-cloud-pair",{detail:t,bubbles:!0,composed:!0})))}});customElements.get("litgui-pin-prompt")||customElements.define("litgui-pin-prompt",class extends rt{static get properties(){return{session:{attribute:!1},revision:{type:Number},_busy:{state:!0},_error:{state:!0}}}constructor(){super(),this._busy=!1,this._error=""}connectedCallback(){super.connectedCallback();let t=0;this._tick=setInterval(()=>{this.session.wait&&(this.session.wait-=1,this.requestUpdate()),++t%5!=0||this._busy||this.session.check()},1e3)}disconnectedCallback(){super.disconnectedCallback(),clearInterval(this._tick)}firstUpdated(){this.renderRoot.querySelector("input").focus({preventScroll:!0})}async _enter(t){if(t.preventDefault(),this._busy||this.session.wait)return;const e=this.renderRoot.querySelector("input");this._busy=!0;const i=await this.session.run("enter",e.value.trim());this._busy=!1,this._error=!0===i?"":i,e.value="",e.focus({preventScroll:!0})}render(){const t=this.session.wait,e=t>60?`${Math.ceil(t/60)} minutes`:`${t} seconds`;return B`
      <form @submit=${this._enter}>
        <h1 aria-label="LitGUI">${ms('<svg xmlns="http://www.w3.org/2000/svg" viewBox="-2 -2 124 48" width="400" height="155">\n  <path d="M12 18 L5 28 L12 38" stroke="#E8E4DC" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" fill="none"/>\n  <path d="M28 38 L35 28 L28 18" stroke="#E8E4DC" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" fill="none"/>\n  <path d="M20 30 C20 30 15 20 15 16 C15 12 17 10 20 10 C23 10 25 12 25 16 C25 20 20 30 20 30Z" fill="#EF9F27" opacity="0.9"/>\n  <path d="M20 26 C20 26 17 20 17 18 C17 15 18 14 20 14 C22 14 23 15 23 18 C23 20 20 26 20 26Z" fill="#F5C475"/>\n  \x3c!-- LitGUI wordmark — DM Sans outlined --\x3e\n  <path fill="#E8E4DC" transform="translate(42.000 38.000) scale(0.028000 -0.028000)" d="M73 0V700H173V79H493V0Z"/>\n  <path fill="#E8E4DC" transform="translate(57.036 38.000) scale(0.028000 -0.028000)" d="M75 0V504H175V0ZM126 599Q97 599 78.5 617.0Q60 635 60 663Q60 690 78.5 707.5Q97 725 126 725Q154 725 173.0 707.5Q192 690 192 663Q192 635 173.0 617.0Q154 599 126 599Z"/>\n  <path fill="#E8E4DC" transform="translate(64.036 38.000) scale(0.028000 -0.028000)" d="M276 0Q228 0 193.0 15.0Q158 30 139.0 65.0Q120 100 120 160V419H33V504H120L132 630H220V504H363V419H220V159Q220 116 238.0 100.5Q256 85 300 85H358V0Z"/>\n  <path fill="#8A8478" transform="translate(75.376 38.000) scale(0.028000 -0.028000)" d="M376 -12Q278 -12 204.0 33.5Q130 79 89.5 160.5Q49 242 49 350Q49 457 90.5 538.5Q132 620 207.5 666.0Q283 712 386 712Q502 712 580.0 656.0Q658 600 680 500H598Q584 568 528.5 608.0Q473 648 386 648Q306 648 246.5 612.0Q187 576 154.0 509.5Q121 443 121 350Q121 257 153.5 190.0Q186 123 243.5 87.0Q301 51 376 51Q494 51 553.5 121.0Q613 191 621 314H410V371H693V0H629L623 124Q597 81 563.5 50.0Q530 19 484.5 3.5Q439 -12 376 -12Z"/>\n  <path fill="#8A8478" transform="translate(96.516 38.000) scale(0.028000 -0.028000)" d="M324 -12Q253 -12 195.5 16.0Q138 44 104.0 103.5Q70 163 70 255V700H140V254Q140 183 163.5 137.5Q187 92 229.0 71.0Q271 50 325 50Q380 50 421.0 71.0Q462 92 485.0 137.5Q508 183 508 254V700H578V255Q578 163 544.0 103.5Q510 44 452.5 16.0Q395 -12 324 -12Z"/>\n  <path fill="#8A8478" transform="translate(114.660 38.000) scale(0.028000 -0.028000)" d="M78 0V700H148V0Z"/>\n</svg>')}</h1>
        <label>PIN<input type="text" inputmode="numeric" maxlength="12" autocomplete="off" /></label>
        <p class="error" role="alert">${t?`Too many wrong tries. Try again in ${e}.`:this._error}</p>
        <button ?disabled=${this._busy||t>0}>${this._busy?"Checking…":"Open"}</button>
        <p>LitGUI then remembers this browser.</p>
      </form>
    `}static get styles(){return a`
      :host { display: grid; place-items: safe center; height: 100%; overflow: auto; box-sizing: border-box; padding: 24px; background: var(--primary-background-color, #0c0b09); color: var(--primary-text-color, #e0e0e0); }
      form { width: 100%; max-width: 300px; }
      h1 { margin: 0 0 32px; }
      h1 svg { display: block; width: 220px; max-width: 100%; height: auto; margin: 0 auto; transform: translateX(-1.2%); /* its drawing sits that far to the right */ }
      p { margin: 12px 0; text-align: center; font-size: 13px; line-height: 1.4; color: var(--secondary-text-color, #999); }
      .error { color: var(--error-color, #cf6679); }
      .error:empty { display: none; }
      label { font-size: 13px; }
      /* not type=password: on plain http the browser warns, and offers to keep the PIN */
      input { display: block; box-sizing: border-box; width: 100%; margin: 4px 0 12px; padding: 12px; font-size: 18px; text-align: center; border-radius: 8px; border: 1px solid var(--divider-color, #333); background: var(--card-background-color, #1a1a1a); color: inherit; -webkit-text-security: disc; }
      button { width: 100%; min-height: 48px; padding: 8px 20px; border: none; border-radius: 8px; font: inherit; font-size: 14px; font-weight: 600; cursor: pointer; background: var(--primary-color, #ef9f27); color: #111; }
      button:disabled { opacity: 0.5; }
      input:focus-visible, button:focus-visible { outline: 2px solid var(--primary-color, #ef9f27); outline-offset: 2px; }
    `}});const Io={mpd:"Local",qobuz:"Qobuz",tidal:"TIDAL",spotify:"Spotify",spop:"Spotify",webradio:"Radio",pandora:"Pandora",youtube:"YouTube",youtube2:"YouTube",ytmusic:"YouTube Music",qobuzconnect:"Qobuz Connect",tidalconnect:"TIDAL Connect",airplay_emulation:"AirPlay",soloist_connect:"Spotify Connect"},Mo=6e5,Vo=t=>!t||!(!t.missed&&!t.response?.missed);function Do(t){return t?Io[t]||t.charAt(0).toUpperCase()+t.slice(1):""}customElements.define("volumio-panel",class extends rt{static get properties(){return{hass:{type:Object},narrow:{type:Boolean},route:{type:Object},panel:{type:Object},_queue:{type:Array,state:!0},_activeView:{type:String,state:!0},_navMode:{type:String,state:!0},_isMobile:{type:Boolean,state:!0},_showQueue:{type:Boolean,state:!0},_showNavFlyout:{type:Boolean,state:!0},_isFavorite:{type:Boolean,state:!0},_browseStack:{type:Array,state:!0},_browseItems:{type:Array,state:!0},_browseLoading:{type:Boolean,state:!0},_listNotes:{type:Object,state:!0},_browseContext:{type:Object,state:!0},_artistBio:{type:String,state:!0},_similarArtists:{type:Array,state:!0},_albumStory:{type:String,state:!0},_albumCredits:{type:Array,state:!0},_metadataLoading:{type:Object,state:!0},_searchResults:{type:Object,state:!0},_searchLoading:{type:Boolean,state:!0},_searchQuery:{type:String,state:!0},_searchTrail:{type:Array,state:!0},_browseSources:{type:Array,state:!0},_activeSourceUri:{type:String,state:!0},_devices:{type:Array,state:!0},_activeDeviceId:{type:String,state:!0},_ctxOpen:{type:Boolean,state:!0},_ctxX:{type:Number,state:!0},_ctxY:{type:Number,state:!0},_ctxItems:{type:Array,state:!0},_ctxTarget:{type:Object,state:!0},_ctxPlaylists:{type:Array,state:!0},_aiOpen:{type:Boolean,state:!0},_aiRadio:{type:String,state:!0},_aiRadioCancel:{type:Boolean,state:!0},_devicesOpen:{type:Boolean,state:!0},_zonesRevision:{type:Number,state:!0},_homeRevision:{type:Number,state:!0},_pinRevision:{type:Number,state:!0},_toastMessage:{type:String,state:!0},_toastOpen:{type:Boolean,state:!0},_toastUndo:{type:String,state:!0},_toastUndoData:{type:Object,state:!0},_tapFailures:{type:Number,state:!0},_queueConfirmClear:{type:Boolean,state:!0},_queueSaveOpen:{type:Boolean,state:!0},_queueSaveName:{type:String,state:!0},_dragIndex:{type:Number,state:!0},_dragOverIndex:{type:Number,state:!0},_playlistItems:{type:Array,state:!0},_playlistDetailItems:{type:Array,state:!0},_playlistDetailContext:{type:Object,state:!0},_playlistLoading:{type:Boolean,state:!0},_playlistDetailLoading:{type:Boolean,state:!0},_favoritesItems:{type:Array,state:!0},_favoritesLoading:{type:Boolean,state:!0},_history:{type:Array,state:!0},_settingClickAction:{type:String,state:!0},_settingQueueThumbnails:{type:Boolean,state:!0},_settingBrowseViewMode:{type:String,state:!0},_cloudStatus:{type:Object,state:!0},_cloudPairPending:{type:Boolean,state:!0},_cloudPairError:{type:String,state:!0},_aiStatus:{type:Object,state:!0},_aiSourcesBusy:{type:Boolean,state:!0},_novaOffered:{type:Boolean,state:!0}}}static get styles(){return[lt,a`
        :host {
          display: block;
          height: 100%;
          background: var(--primary-background-color, #121212);
          color: var(--primary-text-color, #e0e0e0);
          font-family: var(--ha-font-family, Roboto, sans-serif);
          box-sizing: border-box;
          overflow: hidden;
          /* Every scrolling area in here, in the theme's own colour: a light bar on a dark page, a dark one on a light page. */
          scrollbar-color: var(--secondary-text-color, #999) transparent;
        }

        *,
        *::before,
        *::after {
          box-sizing: border-box;
        }

        .shell {
          display: grid;
          grid-template-rows: auto 1fr auto;
          height: 100%;
        }

        /* ── Three-zone content area ─────────────── */
        .content-area {
          display: grid;
          grid-template-columns: auto 1fr auto;
          overflow: hidden;
          position: relative;
        }

        .left-zone {
          overflow: hidden;
          transition: width 0.2s ease;
        }

        .left-zone.pinned {
          width: var(--volumio-nav-width-pinned, 240px);
        }

        .left-zone.collapsed {
          width: var(--volumio-nav-width-collapsed, 56px);
        }

        .left-zone.hidden {
          width: 0;
        }

        .center-zone {
          /* T70-S: always the 1fr column; with the left and right zones hidden (a landscape phone) it
             used to fall into the first, auto-sized column and shrink to its content. */
          grid-column: 2;
          overflow-y: auto;
          overflow-x: hidden;
          min-width: 0;
        }

        .right-zone {
          overflow: hidden;
          transition: width 0.2s ease;
        }

        .right-zone.pinned {
          width: var(--volumio-queue-width, 320px);
          border-left: 1px solid var(--divider-color, rgba(255,255,255,0.08));
          overflow-y: auto;
        }

        .right-zone.hidden {
          width: 0;
        }

        /* ── Flyout overlay ──────────────────────── */
        .flyout-scrim {
          position: fixed;
          inset: 0;
          background: rgba(0, 0, 0, 0.5);
          z-index: 190;
        }

        .flyout-panel {
          position: fixed;
          top: 0;
          bottom: 0;
          z-index: 200;
          transition: transform 0.2s ease-out;
        }

        .flyout-panel.left {
          left: 0;
          width: var(--volumio-nav-width-pinned, 240px);
        }

        .flyout-panel.right {
          right: 0;
          width: var(--volumio-queue-width, 320px);
        }

        /* ── Queue panel ─────────────────────────── */
        .queue-panel {
          display: flex;
          flex-direction: column;
          height: 100%;
        }

        .queue-header {
          display: flex;
          align-items: center;
          padding: 12px 16px;
          border-bottom: 1px solid var(--divider-color, rgba(255, 255, 255, 0.06));
          gap: 8px;
          flex-shrink: 0;
        }

        .queue-title {
          font-size: 16px;
          font-weight: 600;
          color: var(--primary-text-color);
        }

        .queue-count {
          font-size: 12px;
          color: var(--secondary-text-color);
          flex: 1;
        }

        .queue-clear-btn {
          width: 32px;
          height: 32px;
          border-radius: 50%;
          border: none;
          background: transparent;
          color: var(--secondary-text-color);
          cursor: pointer;
          display: flex;
          align-items: center;
          justify-content: center;
          padding: 0;
        }

        .queue-clear-btn.queue-ai-btn {
          width: auto;
          border-radius: 16px;
          padding: 0 10px 0 8px;
          gap: 4px;
        }

        .queue-ai-btn span {
          font-size: 12px;
          font-weight: 600;
        }

        .queue-clear-btn:hover {
          background: var(--divider-color, rgba(255, 255, 255, 0.08));
          color: var(--primary-text-color);
        }

        .queue-clear-btn litgui-icon {
          --mdc-icon-size: 18px;
        }

        .queue-list {
          overflow-y: auto;
          flex: 1;
        }

        .queue-empty {
          padding: 32px 16px;
          text-align: center;
          color: var(--secondary-text-color);
          font-size: 14px;
        }

        .queue-item {
          display: flex;
          align-items: center;
          padding: 6px 16px;
          gap: 10px;
          cursor: pointer;
          transition: background 0.1s;
        }

        .queue-item:hover {
          background: var(--divider-color, rgba(255, 255, 255, 0.06));
        }

        .queue-item.playing {
          border-left: 3px solid var(--primary-color, #03a9f4);
        }

        .queue-item.playing .qi-title {
          color: var(--primary-color, #03a9f4);
        }

        .qi-art {
          width: 40px;
          height: 40px;
          border-radius: 4px;
          overflow: hidden;
          flex-shrink: 0;
          background: var(--card-background-color, #2a2a2a);
          display: flex;
          align-items: center;
          justify-content: center;
        }

        .qi-art img {
          width: 100%;
          height: 100%;
          object-fit: cover;
        }

        .qi-art litgui-icon {
          --mdc-icon-size: 18px;
          color: var(--secondary-text-color);
          opacity: 0.4;
        }

        .qi-info {
          flex: 1;
          min-width: 0;
        }

        .qi-title {
          font-size: 13px;
          font-weight: 500;
          color: var(--primary-text-color);
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }

        .qi-artist {
          font-size: 12px;
          color: var(--secondary-text-color);
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }

        .qi-eq {
          --mdc-icon-size: 16px;
          color: var(--primary-color, #03a9f4);
          flex-shrink: 0;
        }

        /* ── Queue drag handle ───────────────────── */
        .qi-drag {
          width: 20px;
          display: flex;
          align-items: center;
          justify-content: center;
          cursor: grab;
          color: var(--secondary-text-color);
          opacity: 0;
          transition: opacity 0.1s;
          flex-shrink: 0;
          touch-action: none;
        }
        .qi-drag:active { cursor: grabbing; }
        .queue-item:hover .qi-drag { opacity: 0.6; }
        .qi-drag litgui-icon { --mdc-icon-size: 14px; }

        .queue-item.dragging {
          opacity: 0.4;
          background: var(--divider-color, rgba(255, 255, 255, 0.04));
        }

        .queue-item.drag-over-above {
          border-top: 2px solid var(--primary-color, #03a9f4);
        }
        .queue-item.drag-over-below {
          border-bottom: 2px solid var(--primary-color, #03a9f4);
        }

        /* ── Queue remove button ─────────────────── */
        .qi-remove {
          width: 24px;
          height: 24px;
          border-radius: 50%;
          border: none;
          background: transparent;
          color: var(--secondary-text-color);
          cursor: pointer;
          display: flex;
          align-items: center;
          justify-content: center;
          padding: 0;
          opacity: 0;
          transition: opacity 0.1s, background 0.1s;
          flex-shrink: 0;
        }
        .queue-item:hover .qi-remove { opacity: 1; }
        .qi-remove:hover {
          background: var(--divider-color, rgba(255, 255, 255, 0.08));
          color: var(--error-color, #f44336);
        }
        .qi-remove litgui-icon { --mdc-icon-size: 14px; }

        /* ── Queue header actions ─────────────────── */
        .queue-actions {
          display: flex;
          align-items: center;
          gap: 4px;
        }

        /* ── Confirmation bar ─────────────────────── */
        .confirm-bar {
          display: flex;
          align-items: center;
          justify-content: space-between;
          padding: 8px 16px;
          background: var(--card-background-color, #2a2a2a);
          border-bottom: 1px solid var(--divider-color, rgba(255, 255, 255, 0.08));
          font-size: 13px;
          color: var(--primary-text-color);
        }
        .confirm-bar .confirm-btns {
          display: flex;
          gap: 8px;
        }
        .confirm-bar button {
          padding: 4px 12px;
          border-radius: 4px;
          border: none;
          font-size: 12px;
          cursor: pointer;
        }
        .confirm-bar .btn-yes {
          background: var(--error-color, #f44336);
          color: #fff;
        }
        .confirm-bar .btn-no {
          background: var(--divider-color, rgba(255, 255, 255, 0.12));
          color: var(--primary-text-color);
        }

        /* ── Save as playlist dialog ──────────────── */
        .save-dialog {
          display: flex;
          align-items: center;
          gap: 8px;
          padding: 8px 16px;
          border-bottom: 1px solid var(--divider-color, rgba(255, 255, 255, 0.08));
        }
        .save-dialog input {
          flex: 1;
          padding: 6px 10px;
          border-radius: 4px;
          border: 1px solid var(--divider-color, rgba(255, 255, 255, 0.12));
          background: transparent;
          color: var(--primary-text-color);
          font-size: 13px;
          outline: none;
        }
        .save-dialog input:focus {
          border-color: var(--primary-color, #03a9f4);
        }
        .save-dialog button {
          padding: 6px 12px;
          border-radius: 4px;
          border: none;
          font-size: 12px;
          cursor: pointer;
          background: var(--primary-color, #03a9f4);
          color: #fff;
        }

        /* ── Queue empty state ────────────────────── */
        .queue-empty-state {
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          padding: 48px 16px;
          text-align: center;
          gap: 12px;
          color: var(--secondary-text-color);
          font-size: 13px;
        }
        .queue-empty-state litgui-icon {
          --mdc-icon-size: 32px;
          opacity: 0.3;
        }
        .queue-empty-state .browse-btn {
          padding: 6px 16px;
          border-radius: 16px;
          border: 1px solid var(--divider-color, rgba(255, 255, 255, 0.12));
          background: transparent;
          color: var(--primary-text-color);
          font-size: 12px;
          cursor: pointer;
          margin-top: 4px;
        }
        .queue-empty-state .browse-btn:hover {
          background: var(--divider-color, rgba(255, 255, 255, 0.08));
        }

        /* ── Equalizer animation ──────────────────── */
        @keyframes eq-bar1 { 0%,100%{height:3px} 50%{height:12px} }
        @keyframes eq-bar2 { 0%,100%{height:8px} 50%{height:4px} }
        @keyframes eq-bar3 { 0%,100%{height:5px} 50%{height:11px} }
        .eq-bars {
          display: flex;
          align-items: flex-end;
          gap: 2px;
          height: 14px;
          flex-shrink: 0;
        }
        .eq-bars span {
          width: 3px;
          background: var(--primary-color, #03a9f4);
          border-radius: 1px;
        }
        .eq-bars span:nth-child(1) { height: 3px; }
        .eq-bars span:nth-child(2) { height: 8px; }
        .eq-bars span:nth-child(3) { height: 5px; }
        .eq-bars.moving span:nth-child(1) { animation: eq-bar1 0.8s ease-in-out infinite; }
        .eq-bars.moving span:nth-child(2) { animation: eq-bar2 0.6s ease-in-out infinite 0.1s; }
        .eq-bars.moving span:nth-child(3) { animation: eq-bar3 0.7s ease-in-out infinite 0.2s; }

        /* ── Placeholder views ───────────────────── */
        .placeholder-view {
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          height: 100%;
          padding: var(--volumio-space-xxl, 48px);
          text-align: center;
          gap: var(--volumio-space-md, 16px);
        }

        .placeholder-view litgui-icon {
          --mdc-icon-size: 48px;
          color: var(--secondary-text-color);
          opacity: 0.3;
        }

        .placeholder-view .view-title {
          font-size: 22px;
          font-weight: 700;
          color: var(--primary-text-color);
        }

        .placeholder-view .view-desc {
          font-size: 14px;
          color: var(--secondary-text-color);
        }

        /* ── Mobile shell (T48 Phase 1) ──────────── */
        .shell-mobile {
          display: flex;
          flex-direction: column;
          height: 100%;
          overflow: hidden;
        }
        .shell-mobile .mobile-main {
          flex: 1;
          overflow-y: auto;
          overflow-x: hidden;
          min-height: 0;
        }
        .shell-mobile .flyout-panel.left {
          width: var(--volumio-nav-width-pinned, 240px);
        }
        .shell-mobile .flyout-panel.right {
          width: var(--volumio-mobile-drawer-width, min(320px, 86vw));
        }
        /* Left drawer: bound height only — volumio-left-nav scrolls internally via .nav-scroll */
        .shell-mobile .flyout-panel.left {
          height: 100dvh;
          max-height: 100dvh;
          overflow: hidden;
        }
        /* Right drawer (queue): no inner scroller, so the panel scrolls itself */
        .shell-mobile .flyout-panel.right {
          height: 100dvh;
          max-height: 100dvh;
          overflow-y: auto;
          overflow-x: hidden;
          -webkit-overflow-scrolling: touch;
          overscroll-behavior: contain;
          padding-bottom: env(safe-area-inset-bottom, 0px);
        }
        .shell-mobile .flyout-panel.left {
          padding-top: env(safe-area-inset-top, 0px);
        }
        .shell-mobile .flyout-panel.left,
        .shell-mobile .flyout-panel.right {
          background: var(--card-background-color, #1a1a1a);
        }

        .shell-mobile .mobile-row2 {
          display: flex;
          align-items: center;
          gap: 4px;
          min-height: 40px;
          padding: 0 4px;
          background: var(--card-background-color, #1a1a1a);
          border-bottom: 1px solid var(--divider-color, rgba(255, 255, 255, 0.08));
        }
        .shell-mobile .mobile-back {
          width: 40px;
          height: 40px;
          display: flex;
          align-items: center;
          justify-content: center;
          border: none;
          background: transparent;
          color: var(--primary-text-color);
          cursor: pointer;
          flex: 0 0 auto;
        }
        .shell-mobile .mobile-row2 volumio-breadcrumb-bar {
          flex: 1;
          min-width: 0;
        }
      `]}constructor(){super();const t=(this.getAttribute("cloud-host")||"").toLowerCase();this._cloudHost=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.litgui\.(app|dev)$/.test(t)&&t===window.location.host.toLowerCase()?t:null,t&&!this._cloudHost&&console.error("[volumio-panel] Invalid cloud-host attribute — panel inert:",t),this._mode=this._cloudHost?"cloud":this.hasAttribute("standalone")?"volumio":"ha",this._adapter=function(t="ha"){switch(t){case"volumio":return new fe;case"cloud":return new we;case"ha":return new Pt;default:return console.warn(`[adapters] Unknown mode "${t}" — falling back to HA adapter`),new Pt}}(this._mode),this._adapterConnected=!1,this._queue=[],this._queueWaits=[],this._placing=Promise.resolve(),this._placeMs=15e3,this._activeView="now-playing",this._navMode="collapsed",this._isMobile=!1,this._showQueue=!1,this._showNavFlyout=!1,this._isFavorite=!1,this._favoritesCache=[],this._lastUri=null,this._keyHandler=this._onKeyDown.bind(this),this._sentinelArmed=!1,this._sentinelQueued=!1,this._historySeeded=!1,this._browseStack=[],this._browseItems=[],this._browseLoading=!1,this._browseContext=null,this._artistBio=null,this._similarArtists=[],this._albumStory=null,this._albumCredits=[],this._metadataLoading={bio:!1,similar:!1,story:!1,credits:!1},this._metadataArtistKey=null,this._metadataAlbumKey=null,this._searchResults=null,this._searchLoading=!1,this._listAsks={},this._playAsks=0,this._listNotes={},this._searchQuery="",this._searchTrail=[],this._browseSources=[],this._activeSourceUri="",this._devices=[],this._activeDeviceId="",this._ctxOpen=!1,this._ctxX=0,this._ctxY=0,this._ctxItems=[],this._ctxTarget=null,this._ctxPlaylists=[],this._aiOpen=!1,this._aiRadio="",this._aiRadioFrom="",this._aiKeep={};const e="cloud"===this._mode&&this._takeAiParam();this._aiWanted="1"===e,"sources"===e&&(this._activeView="settings"),this._aiStatus=null,this._aiAsking=!1,this._pinWaits=[],this._aiSourcesBusy=!1,this._novaOffered=null,this._interfacesAsked=!1,this._aiChanges=0,this._aiSourcesShown=!1,this._aiTimer=null,this._onVisible=async()=>{"visible"===document.visibilityState&&("volumio"===this._mode&&await this._fetchCloudStatus(!0),this._askAi())},this._queueScroll=null,this._toastMessage="",this._toastOpen=!1,this._toastUndo=null,this._toastUndoData=null,this._tapFailures=0,this._queueConfirmClear=!1,this._queueSaveOpen=!1,this._queueSaveName="",this._dragIndex=-1,this._dragOverIndex=-1,this._playlistItems=[],this._playlistDetailItems=[],this._playlistDetailContext=null,this._playlistLoading=!1,this._playlistDetailLoading=!1,this._favoritesItems=[],this._favoritesLoading=!1;try{const t=JSON.parse(St("volumio-ws-history","[]"));this._history=Array.isArray(t)?t:[]}catch{this._history=[]}this._devicesOpen=!1,this._zonesRevision=0,this._zones="volumio"!==this._mode&&"cloud"!==this._mode||window.top!==window.self?null:new Cs({away:"cloud"===this._mode,request:(t,e)=>this._adapter.zonesRequest(t,e),service:Do,onChange:()=>{this._zonesRevision++}}),this._homeRevision=0,this._home="volumio"!==this._mode&&"cloud"!==this._mode||window.top!==window.self?null:new Ys({away:"cloud"===this._mode,request:(t,e)=>this._adapter.homeRequest(t,e),onChange:()=>{this._homeRevision++}}),this._pinRevision=0,this._pin="volumio"===this._mode?new oo({request:(t,e)=>this._adapter.pinRequest(t,e),seal:Jt,onChange:()=>{this._pinRevision++,this._pinEntered()}}):null,this._onPinVisible=()=>{"visible"===document.visibilityState&&this._pin.check()},this._homeTimer=null,this._onHomeVisible=()=>{"visible"===document.visibilityState&&this._home.refresh()},this._settingClickAction=St("volumio-default-click","play_now"),this._settingQueueThumbnails="false"!==St("volumio-queue-thumbnails"),this._settingBrowseViewMode=St("volumio-browse-view-mode","grid"),this._cloudStatus=null,this._cloudAsks=0,this._cloudAnswered=0,this._pairSubmittedAt=0,this._cloudPairPending=!1,this._cloudPairError="",this._cloudPollTimer=null,this._plainTitle="",this._volumioName="",this._dashboardName=""}connectedCallback(){if(super.connectedCallback(),this._applyBreakpoint(),window.addEventListener("resize",this._onResize),window.addEventListener("keydown",this._keyHandler),window.addEventListener("popstate",this._onPopState),this._historySeeded||(this._historySeeded=!0,this._pushHistorySentinel()),this._adapter.onQueueChange(t=>{this._takeQueue(t),this._correctHistory()}),this._adapter.onDevicesChange(({devices:t,activeId:e})=>{const i=this._activeDeviceId,s=e||"";this._devices=t,this._activeDeviceId=s,s&&i&&i!==s?this._onActiveDeviceSwitched():s&&!i&&this._adapter.ready&&0===this._browseSources.length&&this._fetchBrowseSources()}),this._adapter.onStateChange(()=>{this.requestUpdate()}),this._adapter.onStaleChange?.(()=>{this.requestUpdate()}),this._adapter.onPlayerMessage=t=>this._showToast(t),this._adapter.onTapFailed=({outcome:t,reason:e})=>{this._showToast(((t,e)=>"cant_play"===e?"This song can't be played right now. Try another one.":$t[t]||"Couldn't reach your player.")(t,e)),this._tapFailures+=1},this._adapter.onTapDropped=({cmd:t})=>{"volume"===t&&(this._tapFailures+=1)},"cloud"===this._mode){const t=(t,e)=>this.dispatchEvent(new CustomEvent(t,{bubbles:!0,composed:!0,detail:e}));this._adapter.onConnected=()=>{t("cloud-connected",{}),this._askAi(),this._zones?.refresh(),this._home?.refresh()},this._home&&document.addEventListener("visibilitychange",this._onHomeVisible),document.addEventListener("visibilitychange",this._onVisible),this._aiTimer=setInterval(this._onVisible,Mo),this._adapter.onConnectionTrouble=e=>t("cloud-connection-trouble",e),this._adapter.onUnauthorized=()=>t("litgui-unauthorized",{}),this._adapter.connect({host:this._cloudHost}).catch(t=>{console.error("[volumio-panel] Cloud adapter connect failed:",t),this.dispatchEvent(new CustomEvent("cloud-connect-failed",{bubbles:!0,composed:!0,detail:{message:String(t&&t.message?t.message:t)}}))}),this._adapterConnected=!0}else"volumio"===this._mode&&(this._plainTitle||=document.title,this._adapter.onPlayerName=t=>{this._volumioName="string"==typeof t?t.charAt(0).toUpperCase()+t.slice(1):"",this._syncTitle()},this._adapter.connect({host:window.location.hostname,port:3e3}).catch(t=>{console.error("[volumio-panel] Adapter connect failed:",t)}),this._adapterConnected=!0,this._pin&&(this._adapter.pinToken=()=>this._pin.token,this._adapter.onPin=()=>this._askPin()),this._adapter.onAiStatus=t=>{this._aiStatus={...this._aiStatus,...t,job:void 0}},this._fetchCloudStatus().then(()=>this._askAi()),document.addEventListener("visibilitychange",this._onVisible),this._aiTimer=setInterval(this._onVisible,Mo),this._pin.check(),document.addEventListener("visibilitychange",this._onPinVisible),this._zones&&(this._adapter.onZones=(t,e)=>this._zones.hint(t,e,this._devicesOpen)),this._home&&(this._home.refresh(),document.addEventListener("visibilitychange",this._onHomeVisible)))}disconnectedCallback(){super.disconnectedCallback(),this._adapter.disconnect(),document.removeEventListener("visibilitychange",this._onVisible),clearInterval(this._aiTimer),document.removeEventListener("visibilitychange",this._onHomeVisible),document.removeEventListener("visibilitychange",this._onPinVisible),clearInterval(this._homeTimer),this._homeTimer=null,null!==this._cloudPollTimer&&(clearInterval(this._cloudPollTimer),this._cloudPollTimer=null),window.removeEventListener("resize",this._onResize),window.removeEventListener("keydown",this._keyHandler),window.removeEventListener("popstate",this._onPopState)}_onResize=()=>{this._applyBreakpoint()};_onPopState=()=>{const t=this._sentinelArmed;this._sentinelArmed=!1,t&&this._canGoBack&&(this._onBack(),this._pushHistorySentinel())};_pushHistorySentinel(){if(!this._sentinelArmed&&!this._sentinelQueued){this._sentinelQueued=!0,queueMicrotask(()=>{this._sentinelQueued=!1});try{history.pushState({litgui:!0},""),this._sentinelArmed=!0}catch(t){}}}_applyBreakpoint(){this._isMobile=window.innerWidth<=768;const t=window.innerWidth;t>=1400?(this._navMode="pinned",this._showQueue=!0):t>=1024?this._navMode="collapsed":(this._navMode="hidden",this._showQueue=!1)}willUpdate(t){"ha"===this._mode&&this.hass&&(t.has("hass")||t.has("panel"))&&(this._adapterConnected?this._adapter.updateHass(this.hass,this.panel):(this._adapter.connect({hass:this.hass,panel:this.panel}),this._adapterConnected=!0))}updated(){if(this._syncCloudPolling(),this._syncTitle(),this._syncAiSources(),this._syncInterfaces(),this._syncHome(),this._scrollToAdded(),this._openWantedAi(),!this._adapter.ready)return;0===this._browseSources.length&&this._fetchBrowseSources();const t=this._adapter.getState(),e=t.uri||null;e!==this._lastUri&&(this._lastUri=e,e?(this._checkFavorite(),this._recordHistory(t)):this._isFavorite=!1)}async _callService(t,e={}){const i=await this._adapter.call(t,e);if(!1===i?.response?.success)throw new Error(`${t} not sent`);return i}async _playNow(t,e){const i=this._playAsks+=1;try{return await this._callService(t,e),!0}catch(e){return console.error(`[volumio-panel] ${t} failed:`,e),i===this._playAsks&&this._showToast("Failed to play"),!1}}async _askList(t,e,i={}){const s=this._listAsks,o=s[t]=(s[t]||0)+1,a=()=>this._listAsks===s&&s[t]===o,r=e=>{a()&&(this._listNotes={...this._listNotes,[t]:e})};r("");const n=setTimeout(()=>r("working"),1e4);try{const t=await this._callService(e,i);return r(Vo(t)?"missed":""),a()?t:null}catch(t){if(r("missed"),!a())return null;throw t}finally{clearTimeout(n)}}_dropList(t){this._listAsks[t]=(this._listAsks[t]||0)+1,this._listNotes={...this._listNotes,[t]:""}}_shownListNote(){const t=this._activeView,e="album-detail"===t||"artist-detail"===t;return this._searchQuery&&!e?this._listNotes.search||"":e||"browse"===t&&this._browseStack.length>0?this._listNotes.browse||"":this._listNotes[{playlists:"playlists","playlist-detail":"playlist",favorites:"favorites"}[t]]||""}_getQualityInfo(){const t=this._adapter.getState();if("unavailable"===t.state)return null;return ht({trackType:t.trackType,samplerate:t.samplerate,bitdepth:t.bitdepth,bitrate:t.bitrate,isStream:"channel"===t._raw?.media_content_type})}render(){return this._pin?.asks?B`
        <litgui-pin-prompt
          .session=${this._pin}
          .revision=${this._pinRevision}
        ></litgui-pin-prompt>
      `:this._isMobile?this._renderMobileLayout():this._renderDesktopLayout()}_renderDesktopLayout(){const t=this._adapter.getState(),e=this._getQualityInfo(),i=kt(t,this._activeDeviceId),s=this._getNavSources();return B`
      <div class="shell"
        @volumio-context-menu=${this._onContextMenuRequest}
        @volumio-playlist-select=${this._onPlaylistSelect}
        @volumio-playlist-create=${this._onPlaylistCreate}
        @volumio-playlist-play=${this._onPlaylistPlay}
        @volumio-playlist-enqueue=${this._onPlaylistEnqueue}
        @volumio-playlist-delete=${this._onPlaylistDelete}
        @volumio-playlist-remove-track=${this._onPlaylistRemoveTrack}
        @volumio-history-clear=${this._onHistoryClear}
        @volumio-setting-change=${this._onSettingChange}
        @volumio-set-ui=${this._onSetUi}
        @volumio-cloud-pair=${this._onCloudPair}
        @volumio-cloud-recheck=${()=>this._adapter.askCloudRecheck?.()}
      >
        <volumio-top-bar
          active-view="${this._activeView}"
          .breadcrumb=${[]}
          ?narrow=${this.narrow}
          ?show-back-button=${this._browseStack.length>0||"album-detail"===this._activeView||"artist-detail"===this._activeView||"playlist-detail"===this._activeView||!!this._searchQuery}
          .devices=${this._devices}
          active-device-id="${this._activeDeviceId}"
          @volumio-navigate=${this._onNavigate}
          @volumio-toggle-nav=${this._onToggleNav}
          @volumio-toggle-queue=${this._onToggleQueue}
          @volumio-back=${this._onBack}
          @volumio-search=${this._onSearch}
          @volumio-search-clear=${this._onSearchClear}
          @volumio-device-change=${this._onDeviceChange}
        ></volumio-top-bar>

        <div class="content-area">
          ${this._renderLeftZone(s)}

          <div class="center-zone">
            ${this._searchTrail.length>0&&("album-detail"===this._activeView||"artist-detail"===this._activeView)?B`
                  <volumio-breadcrumb-bar
                    .trail=${this._searchTrail}
                    @volumio-breadcrumb-click=${this._onSearchBreadcrumbClick}
                  ></volumio-breadcrumb-bar>
                `:this._browseStack.length>0&&("browse"===this._activeView||"album-detail"===this._activeView||"artist-detail"===this._activeView)?B`
                    <volumio-breadcrumb-bar
                      .trail=${this._browseStack}
                      @volumio-breadcrumb-click=${this._onBreadcrumbClick}
                    ></volumio-breadcrumb-bar>
                  `:""}
            ${this._renderCenterContent(t,e,i)}
          </div>

          ${this._renderRightZone()}
        </div>

        <volumio-player-bar
          player-state="${t.state}"
          ?starting=${t.isStarting}
          ?stale=${!!this._adapter.stale}
          title="${t.title}"
          artist="${t.artist}"
          album-art="${i}"
          ?no-seek=${!1===t.canSeek}
          .duration=${t.duration}
          .position=${t.position}
          position-updated-at="${t.positionUpdatedAt}"
          .volume=${t.volume}
          ?muted=${t.muted}
          ?shuffle=${t.shuffle}
          repeat="${t.repeat}"
          .quality=${e}
          source="${this._serviceOf(t)}"
          .volumeEnabled=${t.volumeEnabled}
          .isFavorite=${this._isFavorite}
          .tapFailures=${this._tapFailures}
          ?devices=${this._devicesOffered}
          ?devices-open=${this._devicesOpen}
          track-key="${this._trackKey(t)}"
          @volumio-command=${this._onCommand}
          @volumio-navigate=${this._onNavigate}
          @volumio-toggle-favorite=${this._onToggleFavorite}
        ></volumio-player-bar>
      </div>

      ${this._showNavFlyout?B`
        <div class="flyout-scrim" @click=${()=>this._showNavFlyout=!1}></div>
        <div class="flyout-panel left">
          <volumio-left-nav
            .sources=${s}
            mode="flyout"
            .standalone=${"volumio"===this._mode}
            .devices=${this._devicesOffered}
            active-view="${this._activeView}"
            active-source="${this._activeSourceUri}"
            @volumio-navigate=${this._onNavigate}
            @volumio-nav-pin=${this._onNavPin}
          ></volumio-left-nav>
        </div>
      `:""}

      <volumio-context-menu
        ?open=${this._ctxOpen}
        .x=${this._ctxX}
        .y=${this._ctxY}
        .items=${this._ctxItems}
        .submenuItems=${this._ctxPlaylists}
        @volumio-context-action=${this._onContextAction}
        @volumio-context-close=${()=>{this._ctxOpen=!1}}
      ></volumio-context-menu>

      ${this._renderDevices()}
      ${this._renderAiSheet()}

      <volumio-toast-notification
        ?open=${this._toastOpen}
        message="${this._toastMessage}"
        undo-action="${this._toastUndo||""}"
        @volumio-toast-undo=${this._onToastUndo}
        @volumio-toast-dismiss=${()=>{this._toastOpen=!1}}
      ></volumio-toast-notification>
    `}get _canGoBack(){return this._searchTrail.length>0&&("album-detail"===this._activeView||"artist-detail"===this._activeView)||(!!this._searchQuery||("playlist-detail"===this._activeView||("album-detail"===this._activeView||"artist-detail"===this._activeView||this._browseStack.length>=1)))}_trackKey(t){return`${this._activeDeviceId}|${t.uri??""}|${t.queuePosition??""}`}get _mobileHasBreadcrumb(){const t=this._searchTrail.length>0&&("album-detail"===this._activeView||"artist-detail"===this._activeView),e=this._browseStack.length>0&&("browse"===this._activeView||"album-detail"===this._activeView||"artist-detail"===this._activeView);return t||e}_renderMobileLayout(){const t=this._adapter.getState(),e=this._getQualityInfo(),i=kt(t,this._activeDeviceId),s=this._getNavSources();return B`
      <div class="shell-mobile"
        @volumio-context-menu=${this._onContextMenuRequest}
        @volumio-playlist-select=${this._onPlaylistSelect}
        @volumio-playlist-create=${this._onPlaylistCreate}
        @volumio-playlist-play=${this._onPlaylistPlay}
        @volumio-playlist-enqueue=${this._onPlaylistEnqueue}
        @volumio-playlist-delete=${this._onPlaylistDelete}
        @volumio-playlist-remove-track=${this._onPlaylistRemoveTrack}
        @volumio-history-clear=${this._onHistoryClear}
        @volumio-setting-change=${this._onSettingChange}
        @volumio-set-ui=${this._onSetUi}
        @volumio-cloud-pair=${this._onCloudPair}
        @volumio-cloud-recheck=${()=>this._adapter.askCloudRecheck?.()}
      >
        <volumio-top-bar
          ?mobile=${!0}
          active-view="${this._activeView}"
          .breadcrumb=${[]}
          ?narrow=${this.narrow}
          ?show-back-button=${this._browseStack.length>0||"album-detail"===this._activeView||"artist-detail"===this._activeView||"playlist-detail"===this._activeView||!!this._searchQuery}
          .devices=${this._devices}
          active-device-id="${this._activeDeviceId}"
          @volumio-navigate=${this._onNavigate}
          @volumio-toggle-nav=${this._onToggleNav}
          @volumio-toggle-queue=${this._onToggleQueue}
          @volumio-back=${this._onBack}
          @volumio-search=${this._onSearch}
          @volumio-search-clear=${this._onSearchClear}
          @volumio-device-change=${this._onDeviceChange}
        ></volumio-top-bar>

        ${this._canGoBack||this._mobileHasBreadcrumb?B`
          <div class="mobile-row2">
            ${this._canGoBack?B`
              <button class="mobile-back" @click=${this._onBack} aria-label="Back">
                <litgui-icon icon="mdi:arrow-left"></litgui-icon>
              </button>
            `:""}
            ${this._mobileHasBreadcrumb?B`
              ${this._searchTrail.length>0&&("album-detail"===this._activeView||"artist-detail"===this._activeView)?B`
                    <volumio-breadcrumb-bar
                      .trail=${this._searchTrail}
                      @volumio-breadcrumb-click=${this._onSearchBreadcrumbClick}
                    ></volumio-breadcrumb-bar>
                  `:this._browseStack.length>0&&("browse"===this._activeView||"album-detail"===this._activeView||"artist-detail"===this._activeView)?B`
                      <volumio-breadcrumb-bar
                        .trail=${this._browseStack}
                        @volumio-breadcrumb-click=${this._onBreadcrumbClick}
                      ></volumio-breadcrumb-bar>
                    `:""}
            `:""}
          </div>
        `:""}

        <div class="mobile-main">
          ${this._renderCenterContent(t,e,i)}
        </div>

        <volumio-player-bar
          mini
          player-state="${t.state}"
          ?starting=${t.isStarting}
          ?stale=${!!this._adapter.stale}
          .tapFailures=${this._tapFailures}
          ?devices=${this._devicesOffered}
          ?devices-open=${this._devicesOpen}
          title="${t.title}"
          artist="${t.artist}"
          album-art="${i}"
          ?no-seek=${!1===t.canSeek}
          .duration=${t.duration}
          .position=${t.position}
          position-updated-at="${t.positionUpdatedAt}"
          .volume=${t.volume}
          ?muted=${t.muted}
          ?shuffle=${t.shuffle}
          repeat="${t.repeat}"
          .quality=${e}
          source="${this._serviceOf(t)}"
          .volumeEnabled=${t.volumeEnabled}
          .isFavorite=${this._isFavorite}
          @volumio-command=${this._onCommand}
          @volumio-navigate=${this._onNavigate}
          @volumio-toggle-favorite=${this._onToggleFavorite}
        ></volumio-player-bar>

        ${this._showNavFlyout?B`
          <div class="flyout-scrim" @click=${()=>this._showNavFlyout=!1}></div>
          <div class="flyout-panel left">
            <volumio-left-nav
              .sources=${s}
              mode="flyout"
              .standalone=${"volumio"===this._mode}
              .devices=${this._devicesOffered}
              active-view="${this._activeView}"
              active-source="${this._activeSourceUri}"
              @volumio-navigate=${this._onNavigate}
              @volumio-nav-pin=${this._onNavPin}
            ></volumio-left-nav>
          </div>
        `:""}

        ${this._showQueue?B`
          <div class="flyout-scrim" @click=${()=>this._showQueue=!1}></div>
          <div class="flyout-panel right">${this._renderQueuePanel()}</div>
        `:""}

        <volumio-context-menu
          ?open=${this._ctxOpen}
          .x=${this._ctxX}
          .y=${this._ctxY}
          .items=${this._ctxItems}
          .submenuItems=${this._ctxPlaylists}
          @volumio-context-action=${this._onContextAction}
          @volumio-context-close=${()=>{this._ctxOpen=!1}}
        ></volumio-context-menu>

        ${this._renderDevices()}
        ${this._renderAiSheet()}

        <volumio-toast-notification
          ?open=${this._toastOpen}
          message="${this._toastMessage}"
          undo-action="${this._toastUndo||""}"
          @volumio-toast-undo=${this._onToastUndo}
          @volumio-toast-dismiss=${()=>{this._toastOpen=!1}}
        ></volumio-toast-notification>
      </div>
    `}_renderLeftZone(t){return"hidden"===this._navMode?B``:B`
      <div class="left-zone ${this._navMode}">
        <volumio-left-nav
          .sources=${t}
          mode="${this._navMode}"
          .standalone=${"volumio"===this._mode}
          .devices=${this._devicesOffered}
          active-view="${this._activeView}"
          active-source="${this._activeSourceUri}"
          @volumio-navigate=${this._onNavigate}
          @volumio-nav-pin=${this._onNavPin}
        ></volumio-left-nav>
      </div>
    `}_renderRightZone(){return this._showQueue?B`<div class="right-zone pinned">${this._renderQueuePanel()}</div>`:B``}_renderAiSheet(){const t=this._adapter.getState();return B`
      <litgui-ai-sheet
        ?open=${this._aiOpen}
        mode=${this._mode}
        .keep=${this._aiKeep}
        .adapter=${this._adapter}
        .track=${{title:t.title,artist:t.artist,uri:t.uri,position:t.queuePosition}}
        .card=${function(t,e=null){if(!0!==t?.ai)return{text:["idle","revoked"].includes(t?.state)?"This player isn't linked to a LitGUI account.":je};const i=Mi(t,"1",{text:"AI playlists open on litgui.com. You may have to sign in.",label:"Open AI playlists",byHand:"On your LitGUI dashboard, open this player, then AI in its queue."});return"boolean"!=typeof e?.home||e.home&&e.consent||(i.allow=Mi(t,"sources",{text:"The owner can also allow them on this page.",label:"Allow them here",byHand:"The owner can also allow them on this page: open this player from the dashboard, then Settings."})),i}(this._cloudStatus,this._aiStatus)}
        .here=${"volumio"===this._mode&&this._aiAllowed}
        @litgui-ai-close=${()=>{this._aiOpen=!1}}
        @litgui-ai-placed=${this._onAiPlaced}
        @litgui-ai-radio=${this._onAiRadio}
        @litgui-ai-missed=${t=>this._showToast(t.detail.message)}
      ></litgui-ai-sheet>
      <volumio-toast-notification
        ?open=${!!this._aiRadio&&!this._toastOpen&&!this._aiOpen}
        message=${this._aiRadio}
        stay
        action=${this._aiRadioCancel?"Cancel":""}
        @volumio-toast-action=${()=>this._aiSheet?.cancelRadio()}
      ></volumio-toast-notification>
    `}get _aiSheet(){return this.renderRoot.querySelector("litgui-ai-sheet")}get _aiAllowed(){return!0===this._cloudStatus?.ai&&!0===this._aiStatus?.home&&!0===this._aiStatus.consent}async _askPin(){return await this._pin.check(),!this._pin.asks||new Promise(t=>this._pinWaits.push(t))}_pinEntered(){this._pin&&!this._pin.asks&&(this._pinWaits.splice(0).forEach(t=>t(!0)),this._pin.known&&null===this._aiStatus&&this._askAi())}get _aiHere(){return"volumio"===this._mode?this._aiAllowed:"function"==typeof this._adapter.aiRequest}_startAiRadio(t){if(!this._aiHere)return this._onAiOpen();const e=Fi(t);e&&(this._aiRadio||(this._aiRadioFrom=this._adapter.getState().state),this._aiSheet?.startRadio(e))}_onAiRadio(t){const{phase:e,message:i,start:s,placed:o}=t.detail;if("busy"===e)return this._showToast(i);this._aiRadio="building"===e||"placing"===e?i:"",this._aiRadioCancel="building"===e,"placing"!==e&&("building"===e?this._aiOpen=!1:"sheet"===e?this._onAiOpen():"placed"===e?this._playAiRadio(s,o):i&&!this._aiOpen&&this._showToast(i))}async _playAiRadio(t,e){this._aiOpen=!1;for(let i=0;i<20;i++){const i=this._adapter.getState(),s=this._adapter.stale?null:Ki(t,this._aiRadioFrom,e,this._queue,{position:i.queuePosition,state:i.state});if(s)try{return void 0!==s.play&&await this._callService("queue_play_index",{index:s.play}),this._showToast(Ze)}catch{break}await new Promise(t=>setTimeout(t,250))}this._showToast(Ye)}_onAiPlaced(t){const{added:e,count:i,at:s}=t.detail;if(this._showToast(e?e<i?`Added ${e} of ${i} songs to the queue`:`Added ${e} song${1===e?"":"s"} to the queue`:ze),!this._aiOpen)return;this._aiOpen=!1,this._showQueue=!0;const o={added:e,at:s,queue:null,focused:!1};this._queueScroll=o,setTimeout(()=>{this._queueScroll===o&&(this._queueScroll=null)},3e3)}_scrollToAdded(){const t=this._queueScroll;if(!t||t.queue===this._queue||!this._showQueue)return;const e=this.renderRoot.querySelector(".queue-list");e&&!t.focused&&(e.focus({preventScroll:!0}),t.focused=!0);const i=e?.querySelectorAll(".queue-item")[t.at??Math.max(0,this._queue.length-t.added)];i&&(t.queue=this._queue,e.scrollTop+=i.getBoundingClientRect().top-e.getBoundingClientRect().top)}_onAiOpen(){this._isMobile&&(this._showQueue=!1),this._aiOpen=!0,"volumio"===this._mode&&this._fetchCloudStatus().then(()=>this._askAi())}_takeAiParam(){const t=new URL(window.location.href),e=t.searchParams.get(Ii);return"1"!==e&&"sources"!==e?null:(t.searchParams.delete(Ii),history.replaceState(history.state,"",t.pathname+t.search),e)}_openWantedAi(){this._aiWanted&&this._adapter.ready&&(this._aiWanted=!1,this._onAiOpen())}get _devicesOffered(){return!!this._zones?.offered||!!this._home?.offered}_renderDevices(){return this._zones?B`
      <litgui-zones-sheet
        ?open=${this._devicesOpen}
        ?mobile=${this._isMobile}
        .session=${this._zones}
        .revision=${this._zonesRevision}
        .home=${this._home}
        .homeRevision=${this._homeRevision}
        @litgui-zones-close=${()=>{this._devicesOpen=!1}}
      ></litgui-zones-sheet>
    `:""}_syncHome(){if(!this._home)return;this._devicesOpen&&!this._devicesOffered&&(this._devicesOpen=!1);const t="settings"===this._activeView&&!this._home.away;t!==(null!==this._homeTimer)&&(clearInterval(this._homeTimer),this._homeTimer=t?setInterval(this._onHomeVisible,2e3):null,t&&this._home.refresh())}async _onHome(t){const{op:e,ask:i,gone:s}=t.detail;await this._home.decide(e,i)||s()}get _homeShown(){if(!this._home?.link||this._home.away)return null;const{link:t,ask:e,items:i,reachable:s,awayOn:o,lastAway:a}=this._home;return{link:t,ask:e,count:i.length,reachable:s,awayOn:o,lastAway:a}}get _aiOffered(){return"cloud"===this._mode?!!this._aiStatus:"volumio"===this._mode&&!0===this._cloudStatus?.ai}_renderQueuePanel(){const t=0===this._queue.length&&!1===this._adapter.queueKnown,e=this._adapter.getState(),i=e.queuePosition,s=this._adapter.getVolumioUrl();return B`
      <div class="queue-panel">
        <div class="queue-header">
          <span class="queue-title">Queue</span>
          <span class="queue-count">${t?"":`${this._queue.length} track${1!==this._queue.length?"s":""}`}</span>
          <div class="queue-actions">
            ${this._aiOffered?B`<button class="queue-clear-btn queue-ai-btn" @click=${this._onAiOpen} title="AI playlists">
              <litgui-icon icon="mdi:creation"></litgui-icon><span>AI</span>
            </button>`:""}
            <button class="queue-clear-btn" @click=${this._onQueueSaveStart} title="Save as playlist">
              <litgui-icon icon="mdi:content-save-outline"></litgui-icon>
            </button>
            <button class="queue-clear-btn" @click=${this._onQueueClearClick} title="Clear queue">
              <litgui-icon icon="mdi:delete-outline"></litgui-icon>
            </button>
          </div>
        </div>
        ${this._queueConfirmClear?B`
          <div class="confirm-bar">
            <span>Clear queue?</span>
            <div class="confirm-btns">
              <button class="btn-yes" @click=${this._onQueueClear}>Yes</button>
              <button class="btn-no" @click=${()=>{this._queueConfirmClear=!1}}>No</button>
            </div>
          </div>
        `:""}
        ${this._queueSaveOpen?B`
          <div class="save-dialog">
            <input
              type="text"
              placeholder="Playlist name"
              .value=${this._queueSaveName}
              @input=${t=>{this._queueSaveName=t.target.value}}
              @keydown=${t=>{"Enter"===t.key&&this._onQueueSaveConfirm(),"Escape"===t.key&&(this._queueSaveOpen=!1)}}
            />
            <button @click=${this._onQueueSaveConfirm}>Save</button>
          </div>
        `:""}
        <div class="queue-list" tabindex="-1" role="region" aria-label="Queue">
          ${t?B`<div class="queue-empty-state" role="status">Loading queue…</div>`:0===this._queue.length?B`
              <div class="queue-empty-state">
                <litgui-icon icon="mdi:playlist-music-outline"></litgui-icon>
                <div>Queue is empty</div>
                <div>Browse for music to start playing.</div>
                <button class="browse-btn" @click=${()=>this._onNavigate({detail:{view:"browse"}})}>Browse</button>
              </div>`:this._queue.map((t,o)=>t?B`
              <div
                data-index=${o}
                class="queue-item ${o===i?"playing":""} ${o===this._dragIndex?"dragging":""} ${o===this._dragOverIndex?this._dragIndex<o?"drag-over-below":"drag-over-above":""}"
                @click=${()=>this._onQueueItemClick(o)}
                @contextmenu=${e=>this._onQueueContextMenu(e,t,o)}
              >
                <div class="qi-drag"
                  @pointerdown=${t=>this._onDragStart(t,o)}
                >
                  <litgui-icon icon="mdi:drag-horizontal-variant"></litgui-icon>
                </div>
                ${this._settingQueueThumbnails?B`
                  <div class="qi-art">
                    ${t.albumart?B`<img src="${xt(t.albumart,s,this._activeDeviceId)}" alt="" loading="lazy" />`:B`<litgui-icon icon="mdi:music-note"></litgui-icon>`}
                  </div>
                `:""}
                <div class="qi-info">
                  <div class="qi-title">${t.name||t.title||"—"}</div>
                  <div class="qi-artist">${t.artist||""}</div>
                </div>
                ${o===i?B`<div class="eq-bars ${fs(e.state,e.isStarting)?"moving":""}"><span></span><span></span><span></span></div>`:""}
                <button class="qi-remove" @click=${t=>this._onQueueRemove(t,o)} title="Remove">
                  <litgui-icon icon="mdi:close"></litgui-icon>
                </button>
              </div>
            `:"")}
        </div>
      </div>
    `}_renderCenterContent(t,e,i){const s=this._adapter.getVolumioUrl(),o=this._shownListNote();if("working"===o)return this._renderPlaceholder("Still working…","mdi:magnify","Your player is taking its time.");if("missed"===o)return this._renderPlaceholder("No answer","mdi:help-circle","Please try again.");if("album-detail"!==this._activeView&&"artist-detail"!==this._activeView&&this._searchQuery)return this._renderSearchView(t,s);switch(this._activeView){case"now-playing":return B`
          <volumio-now-playing
            player-state="${t.state}"
            ?stale=${!!this._adapter.stale}
            title="${t.title}"
            artist="${t.artist}"
            album="${t.album}"
            album-art="${i}"
            .quality=${e}
            source="${this._serviceOf(t)}"
            .isFavorite=${this._isFavorite}
            ?no-seek=${!1===t.canSeek}
            .duration=${t.duration}
            .position=${t.position}
            position-updated-at="${t.positionUpdatedAt}"
            track-key="${this._trackKey(t)}"
            @volumio-command=${this._onCommand}
            @volumio-navigate=${this._onNavigate}
            @volumio-toggle-favorite=${this._onToggleFavorite}
          ></volumio-now-playing>
        `;case"browse":return this._renderBrowseView(t,s);case"album-detail":return this._renderAlbumDetail(t,s);case"artist-detail":return this._renderArtistDetail(s);case"playlists":return this._renderPlaylistList();case"playlist-detail":return this._renderPlaylistDetail();case"favorites":return this._renderFavorites();case"history":return this._renderHistory();case"settings":return this._renderSettings();default:return this._renderPlaceholder("","mdi:help-circle",`Unknown view: ${this._activeView}`)}}_renderBrowseView(t,e){return 0===this._browseStack.length?B`
        <volumio-browse-source-grid
          .sources=${this._browseSources}
          volumio-url="${e}"
          config-entry-id="${this._activeDeviceId}"
          @volumio-source-select=${this._onSourceSelect}
        ></volumio-browse-source-grid>
      `:B`
      <volumio-browse-list
        .items=${this._browseItems}
        ?loading=${this._browseLoading}
        current-uri="${t.uri}"
        volumio-url="${e}"
        config-entry-id="${this._activeDeviceId}"
        @volumio-item-click=${this._onBrowseItemClick}
        @volumio-item-play=${this._onBrowseItemPlay}
      ></volumio-browse-list>
    `}_renderAlbumDetail(t,e){const i=this._browseContext||{};return B`
      <volumio-album-detail
        album-title="${i.title||""}"
        album-artist="${i.artist||""}"
        album-art="${i.albumart||""}"
        album-uri="${i.uri||""}"
        album-service="${i.service||""}"
        .tracks=${this._browseItems}
        ?loading=${this._browseLoading}
        empty-text="${i.note||""}"
        current-uri="${t.uri}"
        volumio-url="${e}"
        config-entry-id="${this._activeDeviceId}"
        .story=${this._albumStory}
        .credits=${this._albumCredits}
        ?story-loading=${this._metadataLoading.story}
        ?credits-loading=${this._metadataLoading.credits}
        @volumio-track-click=${this._onTrackPlay}
        @volumio-album-play=${this._onAlbumPlay}
        @volumio-album-add-queue=${this._onAlbumAddQueue}
        @volumio-navigate=${this._onNavigate}
        @volumio-similar-artist-click=${this._onSimilarArtistClick}
      ></volumio-album-detail>
    `}_renderArtistDetail(t){const e=this._browseContext||{};return B`
      <volumio-artist-detail
        artist-name="${e.artist||e.title||""}"
        .items=${this._browseItems}
        ?loading=${this._browseLoading}
        volumio-url="${t}"
        config-entry-id="${this._activeDeviceId}"
        .bio=${this._artistBio}
        .similarArtists=${this._similarArtists}
        ?bio-loading=${this._metadataLoading.bio}
        ?similar-loading=${this._metadataLoading.similar}
        @volumio-card-click=${this._onBrowseItemClick}
        @volumio-card-play=${this._onBrowseItemPlay}
        @volumio-similar-artist-click=${this._onSimilarArtistClick}
      ></volumio-artist-detail>
    `}_renderSearchView(t,e){return B`
      <volumio-search-results
        .results=${this._searchResults}
        ?loading=${this._searchLoading}
        query="${this._searchQuery}"
        volumio-url="${e}"
        config-entry-id="${this._activeDeviceId}"
        current-uri="${t.uri}"
        @volumio-card-click=${this._onBrowseItemClick}
        @volumio-card-play=${this._onBrowseItemPlay}
        @volumio-track-click=${this._onTrackPlay}
      ></volumio-search-results>
    `}_renderPlaceholder(t,e,i){return B`
      <div class="placeholder-view">
        <litgui-icon icon="${e}"></litgui-icon>
        <div class="view-title">${t}</div>
        <div class="view-desc">${i}</div>
      </div>
    `}_renderPlaylistList(){return B`
      <volumio-playlist-list
        .playlists=${this._playlistItems}
        ?loading=${this._playlistLoading}
      ></volumio-playlist-list>
    `}_renderPlaylistDetail(){const t=this._playlistDetailContext||{},e=this._adapter.getState(),i=this._adapter.getVolumioUrl();return B`
      <volumio-playlist-detail
        playlist-name="${t.name||""}"
        playlist-uri="${t.uri||""}"
        .tracks=${this._playlistDetailItems}
        ?loading=${this._playlistDetailLoading}
        current-uri="${e.uri}"
        volumio-url="${i}"
        config-entry-id="${this._activeDeviceId}"
        @volumio-track-click=${this._onTrackPlay}
      ></volumio-playlist-detail>
    `}_renderFavorites(){const t=this._adapter.getState(),e=this._adapter.getVolumioUrl();return B`
      <volumio-favorites-view
        .items=${this._favoritesItems}
        ?loading=${this._favoritesLoading}
        current-uri="${t.uri}"
        volumio-url="${e}"
        config-entry-id="${this._activeDeviceId}"
        @volumio-track-click=${this._onTrackPlay}
      ></volumio-favorites-view>
    `}_renderHistory(){const t=this._adapter.getState(),e=this._adapter.getVolumioUrl();return B`
      <volumio-history-view
        .history=${this._history}
        current-uri="${t.uri}"
        volumio-url="${e}"
        config-entry-id="${this._activeDeviceId}"
        @volumio-track-click=${this._onTrackPlay}
      ></volumio-history-view>
    `}_renderSettings(){return B`
      <volumio-settings-panel
        click-action="${this._settingClickAction}"
        ?queue-thumbnails=${this._settingQueueThumbnails}
        browse-view-mode="${this._settingBrowseViewMode}"
        .standalone=${"volumio"===this._mode}
        .cloudStatus=${this._cloudStatus}
        .cloudPairPending=${this._cloudPairPending}
        .cloudPairError=${this._cloudPairError}
        .aiSources=${Ri(this._aiStatus)}
        .aiSourcesBusy=${this._aiSourcesBusy}
        .novaOffered=${this._novaOffered}
        .aiSourcesLink=${"volumio"===this._mode?function(t,e=!1){return!0!==t?.ai?null:Mi(t,"sources",{text:"",label:e?"Change this on litgui.com":"Choose sources on litgui.com",byHand:"To choose them, open this player from your dashboard, then Settings."})}(this._cloudStatus,this._aiAllowed):null}
        .aiHome=${"cloud"===this._mode&&"boolean"==typeof this._aiStatus?.home?{on:this._aiStatus.home,can:!0===this._aiStatus.consent}:null}
        @litgui-ai-home=${this._onAiHome}
        @litgui-ai-source=${this._onAiSource}
        .home=${this._homeShown}
        .pin=${this._pin?.known?this._pin:null}
        .pinRevision=${this._pinRevision}
        @litgui-home=${this._onHome}
        ui-port="${"undefined"!=typeof window&&window.location?window.location.port:""}"
        .aboutInfo=${{volumioUrl:this._adapter.getVolumioUrl(),entityId:this._adapter.entityId,version:"0.2.26"}}
      ></volumio-settings-panel>
    `}_onNavigate(t){const{view:e,source:i,sourceUri:s,artist:o,album:a,pluginName:r}=t.detail||{};if(!e)return;const n=this._activeView;switch(this._isMobile&&(this._showQueue=!1,this._showNavFlyout=!1),e){case"devices":this._showNavFlyout=!1,this._devicesOpen=!this._devicesOpen;break;case"browse":this._activeView="browse",this._showNavFlyout=!1,this._searchTrail=[],this._searchQuery="",this._searchResults=null,s?(this._activeSourceUri=s||"",this._browseStack=[],this._browseTo(s,i||"Browse")):0===this._browseStack.length&&(this._dropList("browse"),this._activeSourceUri="",this._browseItems=[]);break;case"album-detail":if(a){const t=this._adapter.getState(),e=this._serviceOf(t),i=t.artist||"";this._enterAlbumDetail({title:a,artist:i,albumart:t.rawAlbumart||"",uri:"",service:e,song:ts({uri:t.uri,service:e})?t.uri:"",searchTrail:[{title:"Now Playing",uri:"__now_playing__",view:"now-playing"},{title:a,uri:"",view:"album-detail"}]})}else this._activeView="album-detail",this._showNavFlyout=!1;break;case"artist-detail":if(o){const t=this._adapter.getState(),e=this._serviceOf(t),i=`globalUriArtist/${o}`;this._enterArtistDetail({artist:o,uri:i,service:e,searchTrail:[{title:"Now Playing",uri:"__now_playing__",view:"now-playing"},{title:o,uri:i,view:"artist-detail",service:e}]})}else this._activeView="artist-detail",this._showNavFlyout=!1;break;case"playlists":this._activeView="playlists",this._showNavFlyout=!1,this._searchQuery="",this._searchResults=null,this._searchTrail=[],this._loadPlaylists();break;case"favorites":this._activeView="favorites",this._showNavFlyout=!1,this._searchQuery="",this._searchResults=null,this._searchTrail=[],this._loadFavorites();break;default:this._activeView=e,this._showNavFlyout=!1,this._searchQuery="",this._searchResults=null,this._searchTrail=[]}this._activeView!==n&&this._pushHistorySentinel()}_onToggleNav(){"hidden"===this._navMode?this._showNavFlyout=!this._showNavFlyout:"collapsed"===this._navMode?this._navMode="pinned":this._navMode="collapsed"}_onNavPin(t){this._navMode=t.detail.pinned?"pinned":"collapsed",this._showNavFlyout=!1}_onToggleQueue(){this._showQueue=!this._showQueue}_onBack(){if(this._sentinelArmed=!1,this._searchTrail.length>0&&("album-detail"===this._activeView||"artist-detail"===this._activeView))if(this._searchTrail.length>1){this._searchTrail=this._searchTrail.slice(0,-1);const t=this._searchTrail[this._searchTrail.length-1];"artist-detail"===t.view?(this._activeView="artist-detail",this._browseContext=t,this._browseToArtist(t.uri,t.title,t.service||"")):"album-detail"===t.view?(this._activeView="album-detail",this._browseContext={title:t.title||"",artist:"",albumart:"",uri:t.uri||"",service:t.service||""},t.uri&&this._loadBrowseItems(t.uri)):"playlist-detail"===t.view?(this._activeView="playlist-detail",this._browseContext={title:t.title||"",uri:t.uri||"",service:t.service||""},t.uri&&this._loadBrowseItems(t.uri)):"now-playing"===t.view?(this._activeView="now-playing",this._searchTrail=[]):(this._activeView="browse",this._searchTrail=[])}else{const t=this._searchTrail[0];t&&"now-playing"===t.view?this._activeView="now-playing":this._activeView="browse",this._searchTrail=[]}else{if(this._searchQuery)return this._searchQuery="",this._searchResults=null,void(this._searchTrail=[]);if("playlist-detail"!==this._activeView)if("album-detail"!==this._activeView&&"artist-detail"!==this._activeView)if(this._browseStack.length>1){this._browseStack=this._browseStack.slice(0,-1);const t=this._browseStack[this._browseStack.length-1];this._loadBrowseItems(t.uri)}else 1===this._browseStack.length?(this._dropList("browse"),this._browseStack=[],this._browseItems=[],this._activeSourceUri=""):"now-playing"!==this._activeView&&(this._activeView="now-playing");else this._activeView="browse";else this._activeView="playlists"}}async _onDeviceChange(t){const e=t?.detail?.config_entry_id;e&&e!==this._activeDeviceId&&await this._adapter.setDevice(e)}_onActiveDeviceSwitched(){this._listAsks={},this._listNotes={},this._browseStack=[],this._browseItems=[],this._browseLoading=!1,this._browseContext=null,this._artistBio=null,this._similarArtists=[],this._albumStory=null,this._albumCredits=[],this._metadataLoading={bio:!1,similar:!1,story:!1,credits:!1},this._metadataArtistKey=null,this._metadataAlbumKey=null,this._browseSources=[],this._activeSourceUri="",this._searchResults=null,this._searchLoading=!1,this._searchQuery="",this._searchTrail=[],this._playlistItems=[],this._playlistDetailItems=[],this._playlistDetailContext=null,this._playlistLoading=!1,this._playlistDetailLoading=!1,this._favoritesItems=[],this._favoritesLoading=!1,this._favoritesCache=[],this._isFavorite=!1,this._lastUri=null,this._queue=[];for(const t of this._queueWaits.splice(0))t(!1);this._queueConfirmClear=!1,this._queueSaveOpen=!1,this._queueSaveName="",this._dragIndex=-1,this._dragOverIndex=-1,this._ctxOpen=!1,this._ctxItems=[],this._ctxTarget=null,this._ctxPlaylists=[],this._toastOpen=!1,this._toastMessage="",this._toastUndo=null,this._toastUndoData=null,this._activeView="now-playing",this._adapter.ready&&this._fetchBrowseSources()}async _fetchBrowseSources(){if(this._adapter.ready)try{const t=await this._callService("get_browse_sources",{}),e=t?.response?.sources||[];e.length>0&&(this._browseSources=e)}catch(t){console.warn("[volumio-panel] get_browse_sources failed:",t.message)}}_getNavSources(){if(this._browseSources.length>0)return this._browseSources;const t=this._adapter.getState();return(t._raw?.source_list||[]).map(t=>({name:t,plugin_name:t.toLowerCase().replace(/\s+/g,""),plugin_type:"music_service",uri:"",albumart:""}))}async _browseTo(t,e){this._pushHistorySentinel(),this._browseStack=[...this._browseStack,{uri:t,title:e}],await this._loadBrowseItems(t)}async _browseToArtist(t,e,i){this._dropList("browse"),this._browseLoading=!0;try{if(i&&t.startsWith("globalUriArtist/")){const s=this._browseContext,o=await this._resolveArtistUri(e,i);if(this._browseContext!==s)return;if(o&&(t=o,this._browseContext&&(this._browseContext={...this._browseContext,uri:t}),this._searchTrail.length>0)){const e=[...this._searchTrail],i=e[e.length-1];"artist-detail"===i.view&&(e[e.length-1]={...i,uri:t},this._searchTrail=e)}}const s=await this._askList("browse","browse",{uri:t});if(!s)return;const o=(s?.response?.navigation||s?.navigation||{}).lists||[],a=[];for(const t of o)if(t.items)for(const e of t.items)"song"!==e.type&&"track"!==e.type&&a.push(e);this._browseItems=a}catch(t){console.error("[volumio-panel] Artist browse failed:",t),this._browseItems=[]}this._browseLoading=!1}async _fetchArtistMetadata(t){if(!t)return this._artistBio=null,this._similarArtists=[],void(this._metadataArtistKey=null);if(this._metadataArtistKey===t)return;this._metadataArtistKey=t,this._artistBio=null,this._similarArtists=[],this._metadataLoading={...this._metadataLoading,bio:!0,similar:!0};const[e,i]=await Promise.allSettled([this._adapter.fetchArtistBio(t),this._adapter.fetchSimilarArtists(t)]);this._artistBio="fulfilled"===e.status?e.value:null,this._similarArtists="fulfilled"===i.status?i.value:[],this._metadataLoading={...this._metadataLoading,bio:!1,similar:!1}}async _fetchAlbumMetadata(t,e){if(!t||!e)return this._albumStory=null,this._albumCredits=[],void(this._metadataAlbumKey=null);const i=t+String.fromCharCode(0)+e;if(this._metadataAlbumKey===i)return;this._metadataAlbumKey=i,this._albumStory=null,this._albumCredits=[],this._metadataLoading={...this._metadataLoading,story:!0,credits:!0};const[s,o]=await Promise.allSettled([this._adapter.fetchAlbumStory(t,e),this._adapter.fetchAlbumCredits(t,e)]);this._albumStory="fulfilled"===s.status?s.value:null,this._albumCredits="fulfilled"===o.status?o.value:[],this._metadataLoading={...this._metadataLoading,story:!1,credits:!1}}_enterArtistDetail({artist:t,uri:e,service:i,searchTrail:s,pushHistory:o=!0}){o&&this._pushHistorySentinel(),this._activeView="artist-detail",this._showNavFlyout=!1,this._browseContext={title:t,artist:t,uri:e,service:i||""},void 0!==s&&(this._searchTrail=s),this._fetchArtistMetadata(t),this._browseToArtist(e,t,i||"")}_enterAlbumDetail({title:t,artist:e,albumart:i,uri:s,service:o,searchTrail:a,skipLoad:r,song:n,pushHistory:l=!0}){if(l&&this._pushHistorySentinel(),this._activeView="album-detail",this._showNavFlyout=!1,this._browseContext={title:t,artist:e||"",albumart:i||"",uri:s||"",service:o||""},this._dropList("browse"),this._browseLoading=!1,this._browseItems=[],void 0!==a&&(this._searchTrail=a),n)return this._fetchAlbumMetadata("",""),void this._browseOwnAlbum(n);this._fetchAlbumMetadata(e||"",t),r||(s?this._loadBrowseItems(s):e&&(this._browseLoading=!0,this._resolveAndBrowseAlbum(t,e,o||"")))}_onSimilarArtistClick(t){const{artist:e,uri:i}=t.detail||{};if(!e||!i)return;const s=this._browseContext?.service||"";let o=this._searchTrail.slice();if(0===o.length){const t=this._browseContext||{},e=this._activeView;"artist-detail"!==e&&"album-detail"!==e||o.push({title:t.title||t.artist||"",uri:t.uri||"",view:e,service:t.service||""})}o.push({title:e,uri:i,view:"artist-detail",service:s}),this._enterArtistDetail({artist:e,uri:i,service:s,searchTrail:o})}async _resolveArtistUri(t,e){try{const i=await this._callService("search",{query:t}),s=(i?.response?.navigation||i?.navigation||{}).lists||[],o=t.toLowerCase();for(const t of s){if((t.title||"").toLowerCase().includes("artist")&&t.items)for(const i of t.items)if(i.service===e&&i.title?.toLowerCase()===o)return i.uri}return null}catch{return null}}async _resolveAlbumUri(t,e,i){try{const s=await this._callService("search",{query:t}),o=(s?.response?.navigation||s?.navigation||{}).lists||[],a=t.toLowerCase(),r=e.toLowerCase();for(const t of o){if((t.title||"").toLowerCase().includes("album")&&t.items)for(const e of t.items)if(e.service===i&&e.title?.toLowerCase()===a&&e.artist?.toLowerCase()===r)return e}const n="mpd"===i?is(s).filter(t=>"mpd"===t?.service&&Ji(t.uri)&&t.title?.toLowerCase()===a):[];for(const t of o){if((t.title||"").toLowerCase().includes("album")&&t.items)for(const e of t.items)if(e.service===i&&e.title?.toLowerCase()===a&&n.length<2)return e}for(const t of o){if((t.title||"").toLowerCase().includes("album")&&t.items)for(const e of t.items)if(e.title?.toLowerCase()===a&&e.artist?.toLowerCase()===r)return e}return null}catch{return null}}async _resolveAndBrowseAlbum(t,e,i){const s=this._browseContext;try{let o="";if(t){const a=await this._resolveAlbumUri(t,e,i);if(this._browseContext!==s)return;a&&(o=a.uri||"",a.albumart&&(this._browseContext={...this._browseContext,albumart:a.albumart}))}if(!o&&"mpd"===i&&e&&t&&(o=`albums://${encodeURIComponent(e)}/${encodeURIComponent(t)}`),o){if(this._browseContext={...this._browseContext,uri:o},this._searchTrail.length>0){const t=[...this._searchTrail],e=t[t.length-1];"album-detail"===e.view&&(t[t.length-1]={...e,uri:o},this._searchTrail=t)}await this._loadBrowseItems(o)}else this._browseLoading=!1}catch{this._browseLoading=!1}}async _browseOwnAlbum(t){const e=this._browseContext,{title:i,artist:s}=e,o=async(t,i)=>{const s=await this._askList("browse",t,i);if(s)return this._browseContext===e&&"album-detail"===this._activeView?Vo(s)?null:s:void(this._browseLoading=!1)},a=(t,e,i)=>{const s=(e.response?.navigation||e.navigation)?.info||{},o=Ji(t);this._browseContext={title:o.title,artist:o.artist,albumart:xt(i||s.albumart||"",this._adapter.getVolumioUrl(),this._activeDeviceId),uri:t,service:"mpd"};const a=this._searchTrail[this._searchTrail.length-1];"album-detail"===a?.view&&(this._searchTrail=[...this._searchTrail.slice(0,-1),{...a,uri:t}]),this._browseItems=is(e),this._browseLoading=!1,this._fetchAlbumMetadata(o.artist,o.title)},r=s?Xi(s,i):"";let n=null;const l=()=>(this._browseLoading=!1,!!n&&(this._dropList("browse"),a(r,n),!0));this._browseLoading=!0;try{if(r){const e=await o("browse",{uri:r});if(void 0===e)return;if(!e)return l();if(ss(e,t))return a(r,e);is(e).length&&(n=e)}const c=await o("search",{query:i});if(void 0===c)return;if(!c)return l();for(const e of function(t,e,i){const s=new Set([i]);return is(t).filter(t=>!("mpd"!==t?.service||t.title!==e||!Ji(t.uri)||s.has(t.uri)||(s.add(t.uri),0)))}(c,i,r).slice(0,5)){const i=await o("browse",{uri:e.uri});if(void 0===i)return;if(!i)return l();if(ss(i,t))return a(e.uri,i,e.albumart)}if(l())return;this._browseContext={...e,note:"This song's album wasn't found in your music library."},this._fetchAlbumMetadata(s,i)}catch(t){console.error("[volumio-panel] Album of a song failed:",t),l()}}async _loadBrowseItems(t){if(!this._adapter.ready)return;this._browseLoading=!0,this._browseItems=[];const e=this._activeView,i=this._browseStack,s=this._searchQuery;try{const o=await this._askList("browse","browse",{uri:t});if(!o)return;const a=o?.response?.navigation||o?.navigation||{},r=a.info||null,n=a.lists||[],l=[];for(const t of n)t.items&&l.push(...t.items);this._browseItems=l;const c=!!r&&("album"===r.type||!!r.album&&!!r.artist&&l.length>0&&l.every(t=>t&&"song"===t.type)),d=this._activeView===e&&"now-playing"!==e&&this._browseStack===i&&this._searchQuery===s;if(c&&d){const e=this._adapter.getVolumioUrl(),i=r.title||r.album||"",s=Ji(t),o=s?.artist||r.artist||"";this._browseContext={title:i,artist:o,albumart:xt(r.albumart||"",e,this._activeDeviceId),uri:s?t:r.uri||t,service:r.service||""},this._activeView="album-detail",this._fetchAlbumMetadata(o,i)}}catch(t){console.error("[volumio-panel] Browse failed:",t),this._browseItems=[]}this._browseLoading=!1}async _loadPlaylists(){if(this._adapter.ready){this._playlistLoading=!0;try{const t=await this._askList("playlists","browse",{uri:"playlists"});if(!t)return;const e=(t?.response?.navigation||t?.navigation||{}).lists||[],i=[];for(const t of e)t.items&&i.push(...t.items);this._playlistItems=i}catch(t){console.error("[volumio-panel] Load playlists failed:",t),this._playlistItems=[]}this._playlistLoading=!1}}async _loadPlaylistDetail(t){if(this._adapter.ready){this._playlistDetailLoading=!0,this._playlistDetailItems=[];try{const e=await this._askList("playlist","browse",{uri:t});if(!e)return;const i=(e?.response?.navigation||e?.navigation||{}).lists||[],s=[];for(const t of i)t.items&&s.push(...t.items);this._playlistDetailItems=s}catch(t){console.error("[volumio-panel] Load playlist detail failed:",t),this._playlistDetailItems=[]}this._playlistDetailLoading=!1}}_onPlaylistSelect(t){const{name:e,uri:i}=t.detail;this._pushHistorySentinel(),this._playlistDetailContext={name:e,uri:i},this._activeView="playlist-detail",this._loadPlaylistDetail(i)}async _onPlaylistCreate(t){const{name:e}=t.detail;try{await this._callService("playlist_create",{name:e}),this._showToast(`Playlist "${e}" created`),this._loadPlaylists()}catch(t){console.error("[volumio-panel] Create playlist failed:",t),this._showToast("Failed to create playlist")}}async _onPlaylistPlay(t){await this._playNow("playlist_play",{name:t.detail.name})}async _onPlaylistEnqueue(t){const{name:e}=t.detail;try{await this._callService("playlist_enqueue",{name:e}),this._showToast(`Playlist "${e}" added to queue`)}catch(t){console.error("[volumio-panel] Enqueue playlist failed:",t)}}async _onPlaylistDelete(t){const{name:e}=t.detail;try{await this._callService("playlist_delete",{name:e}),this._showToast(`Playlist "${e}" deleted`),"playlist-detail"===this._activeView&&this._playlistDetailContext?.name===e&&(this._activeView="playlists"),this._loadPlaylists()}catch(t){console.error("[volumio-panel] Delete playlist failed:",t),this._showToast("Failed to delete playlist")}}async _onPlaylistRemoveTrack(t){const{playlistName:e,uri:i,service:s}=t.detail;try{await this._callService("playlist_remove_track",{name:e,uri:i,service:s||void 0}),this._showToast("Track removed from playlist"),this._playlistDetailContext?.uri&&this._loadPlaylistDetail(this._playlistDetailContext.uri)}catch(t){console.error("[volumio-panel] Remove track from playlist failed:",t),this._showToast("Failed to remove track")}}async _loadFavorites(){if(this._adapter.ready){this._favoritesLoading=!0;try{const t=await this._askList("favorites","favorites_list");if(!t)return;const e=t?.response?.items||[];this._favoritesItems=e,this._favoritesCache=e}catch(t){console.error("[volumio-panel] Load favorites failed:",t),this._favoritesItems=[]}this._favoritesLoading=!1}}_recordHistory(t){if(!t.title||"unavailable"===t.state)return;const e=Date.now();let i=[...this._history];const s=i[0];if(s&&s.uri===t.uri&&e-s.timestamp<6e4)i[0]={...s,timestamp:e};else{const s={uri:t.uri,title:t.title,artist:t.artist,album:t.album,albumart:t.rawAlbumart||"",service:this._serviceOf(t),trackType:t.trackType,samplerate:t.samplerate,bitdepth:t.bitdepth,timestamp:e};i.unshift(s)}i.length>500&&(i=i.slice(0,500)),this._saveHistory(i)}_correctHistory(){const[t,...e]=this._history;if(!t||t.uri!==this._lastUri)return;const i=this._serviceOf({uri:t.uri,source:t.service});i!==t.service&&this._saveHistory([{...t,service:i},...e])}_saveHistory(t){this._history=t,At("volumio-ws-history",JSON.stringify(t))||(t=t.slice(0,250),this._history=t,At("volumio-ws-history",JSON.stringify(t)))}_onHistoryClear(){this._history=[],Ct("volumio-ws-history"),this._showToast("History cleared")}_onSettingChange(t){const{key:e,value:i}=t.detail;switch(e){case"clickAction":this._settingClickAction=i,At("volumio-default-click",i);break;case"queueThumbnails":this._settingQueueThumbnails=i,At("volumio-queue-thumbnails",String(i));break;case"browseViewMode":this._settingBrowseViewMode=i,At("volumio-browse-view-mode",i)}}async _onSetUi(t){const{value:e,label:i}=t.detail||{};if(e){try{await this._adapter.callMethod("controller","miscellanea/appearance","setVolumio3UI",{volumio3_ui:{value:e,label:i||e}})}catch(t){return console.error("[volumio-panel] UI switch failed:",t),void this._showToast("Failed to switch UI")}this._showToast(`Switching to ${i||e}…`),setTimeout(()=>{"undefined"!=typeof window&&window.location&&(window.location.href=`http://${window.location.hostname}/playback`)},1500)}}_syncInterfaces(){"settings"===this._activeView?!this._interfacesAsked&&null===this._novaOffered&&"volumio"===this._mode&&this._adapter.ready&&(this._interfacesAsked=!0,this._adapter.offersNova().then(t=>{this._novaOffered=t})):this._interfacesAsked=!1}async _askAi(){if("cloud"!==this._mode&&("volumio"!==this._mode||!0!==this._cloudStatus?.ai)||this._aiAsking||this._aiSourcesBusy)return;this._aiAsking=!0;const t=this._aiChanges,e=await zi(t=>this._adapter.aiRequest(t));this._aiAsking=!1,void 0!==e&&t===this._aiChanges&&(this._aiStatus=e)}_syncAiSources(){const t="settings"===this._activeView;t!==this._aiSourcesShown&&(this._aiSourcesShown=t,t&&this._askAi())}_onAiSource(t){const{id:e,on:i}=t.detail,s=this._aiStatus;if(!s)return;const o=i?[...s.sources.on,e]:s.sources.on.filter(t=>t!==e);return this._changeAi({...s,sources:{...s.sources,on:o}},t=>async function(t,e,i,s){const o=e.sources.on,a=s?[...o,i]:o.filter(t=>t!==i);let r="network";try{const{epoch:i,consentGen:s}=e.gens,n=await t({op:"sources",sources:a,was:o,expect:{epoch:i,consentGen:s}});if(200===n.status&&n.body?.sources)return{status:{...e,...n.body},message:""};r=n.body?.error}catch{}const n=await zi(t);return void 0===n?{status:e,message:vi(r)}:n?.sources?.on.includes(i)===s?{status:n,message:""}:{status:n,message:"state_changed"===r||"stale_gen"===r?"This was changed on another page. Check it and try again.":vi(r)}}(t,s,e,i))}_onAiHome(t){const{on:e}=t.detail,i=this._aiStatus;if(i)return this._changeAi({...i,home:e},t=>async function(t,e,i){let s="network";try{const{epoch:o,consentGen:a}=e.gens,r=await t({op:"home",on:i,expect:{epoch:o,consentGen:a}});if(200===r.status&&"boolean"==typeof r.body?.home)return{status:{...e,...r.body},message:""};s=r.body?.error}catch{}const o=await zi(t);return void 0===o?{status:e,message:vi(s)}:o?.home===i?{status:o,message:""}:{status:o,message:"state_changed"===s||"stale_gen"===s?"This was changed on another page. Check it and try again.":vi(s)}}(t,i,e))}async _changeAi(t,e){if(this._aiSourcesBusy)return;this._aiSourcesBusy=!0,this._aiChanges+=1,this._aiStatus=t;const{status:i,message:s}=await e(t=>this._adapter.aiRequest(t));this._aiStatus=i,this._aiChanges+=1,this._aiSourcesBusy=!1,s&&this._showToast(s)}_syncCloudPolling(){const t="volumio"===this._mode&&"settings"===this._activeView;t&&null===this._cloudPollTimer?(this._fetchCloudStatus(),this._cloudPollTimer=setInterval(()=>this._fetchCloudStatus(),5e3)):t||null===this._cloudPollTimer||(clearInterval(this._cloudPollTimer),this._cloudPollTimer=null)}_syncTitle(){if("volumio"!==this._mode)return;"unavailable"!==ki(this._cloudStatus)&&(this._dashboardName=Ci(this._cloudStatus)?this._cloudStatus.name:"");const t=Vi(this._dashboardName)||Vi(this._volumioName)||this._plainTitle;document.title!==t&&(document.title=t)}async _fetchCloudStatus(t=!1){const e=++this._cloudAsks,i=await this._adapter.fetchCloudStatus();if(e<this._cloudAnswered)return;if(i?.noAnswer){if(t&&this._cloudStatus)return}else this._cloudAnswered=e;const s=this._pairSubmittedAt&&Date.now()-this._pairSubmittedAt<6e4;i&&"idle"===i.state&&s||(this._pairSubmittedAt=0,this._cloudStatus=i)}async _onCloudPair(t){const{code:e,origin:i}=t.detail||{};this._cloudPairPending=!0,this._cloudPairError="";const s=await this._adapter.submitPairCode(e,"string"==typeof i?i:void 0);s&&s.ok?(this._pairSubmittedAt=Date.now(),this._cloudStatus={state:"claiming",detail:"code submitted",deviceId:this._cloudStatus&&this._cloudStatus.deviceId||""},this._fetchCloudStatus()):(this._cloudPairError=function(t){const e=t?t.status:0,i=t&&t.body?t.body.state:void 0;return 409===e&&"stale"===i?Pi:409===e&&"closed"===i?"Linking was switched off before the code arrived. Switch it on again and enter the code.":409===e?"Pairing isn't available right now. Try again in a few seconds.":400===e||415===e?"That code isn't valid. Check it and try again.":e>=500?"The device couldn't save the code. Try again.":"Couldn't reach the device's pairing service. Try again."}(s),s&&409===s.status&&this._fetchCloudStatus()),this._cloudPairPending=!1}_onSourceSelect(t){const{uri:e,name:i,plugin_name:s}=t.detail;this._activeSourceUri=e||"",this._browseStack=[],this._browseTo(e,i)}_onBrowseItemClick(t){const e=t.detail,i=e.type||"folder";if(Xs.has(i))this._onTrackPlay(t);else{if("album"===i){let t;return(this._searchQuery||this._searchTrail.length>0)&&(t=this._searchTrail.length>0?[...this._searchTrail]:[{title:`Search "${this._searchQuery}"`,uri:"__search__",view:"search"}],1===t.length&&e.service&&t.push({title:Do(e.service),uri:"__source__",view:"source"}),t.push({title:e.title,uri:e.uri,view:"album-detail",service:e.service||""})),void this._enterAlbumDetail({title:e.title,artist:e.artist||"",albumart:e.albumart||"",uri:e.uri,service:e.service||"",searchTrail:t})}if("artist"===i){let t;return(this._searchQuery||this._searchTrail.length>0)&&(t=this._searchTrail.length>0?[...this._searchTrail]:[{title:`Search "${this._searchQuery}"`,uri:"__search__",view:"search"}],1===t.length&&e.service&&t.push({title:Do(e.service),uri:"__source__",view:"source"}),t.push({title:e.title,uri:e.uri,view:"artist-detail",service:e.service||""})),void this._enterArtistDetail({artist:e.title||"",uri:e.uri,service:e.service||"",searchTrail:t})}0===this._searchTrail.length&&(this._searchQuery="",this._searchResults=null),this._browseTo(e.uri,e.title||"Browse")}}async _onBrowseItemPlay(t){const e=t.detail;await this._playNow("replace_and_play",{uri:e.uri,title:e.title||"",service:e.service||"",artist:e.artist||"",albumart:e.albumart||""})}async _onTrackPlay(t){const e=t.detail,i=this._getDefaultClickAction();try{"add_to_queue"===i?(await this._callService("queue_add",{uri:e.uri,title:e.title||"",service:e.service||"",artist:e.artist||"",album:e.album||"",albumart:e.albumart||""}),this._showToast("Added to queue")):await this._playNow("replace_and_play",{uri:e.uri,title:e.title||"",service:e.service||"",artist:e.artist||"",album:e.album||"",albumart:e.albumart||"",type:e.type||"song"})}catch(t){console.error("[volumio-panel] Track add failed:",t),this._showToast("Failed to add to queue")}}async _onAlbumPlay(t){await this._playNow("replace_and_play",{uri:t.detail.uri,service:this._browseContext?.service||""})}async _onAlbumAddQueue(t){const{uri:e}=t.detail,i=(this._browseItems||[]).filter(t=>t&&("song"===t.type||"track"===t.type));if(0!==i.length)try{for(const t of i)await this._callService("queue_add",{uri:t.uri,title:t.title||"",service:t.service||this._browseContext?.service||"",artist:t.artist||"",album:t.album||this._browseContext?.title||"",albumart:t.albumart||""});this._showToast(`Added ${i.length} track${1===i.length?"":"s"} to queue`)}catch(t){console.error("[volumio-panel] Album queue add failed:",t),this._showToast("Failed to add album")}else try{await this._callService("queue_add",{uri:e}),this._showToast("Added to queue")}catch(t){console.error("[volumio-panel] Album queue add failed:",t),this._showToast("Failed to add album")}}async _onQueueItemClick(t){try{await this._callService("queue_play_index",{index:t})}catch(t){console.error("[volumio-panel] Queue play index failed:",t)}}_onQueueClearClick(){this._queueConfirmClear=!0}async _onQueueClear(){this._queueConfirmClear=!1;const t=this._adapter.getState(),e="playing"===t.state||"paused"===t.state;try{if(e&&t.uri){const e={uri:t.uri,title:t.title,artist:t.artist,album:t.album,service:this._serviceOf(t)};if(!await this._playNow("replace_and_play",e))return}else await this._callService("queue_clear",{});this._showToast("Queue cleared")}catch(t){console.error("[volumio-panel] Queue clear failed:",t),this._showToast("Failed to clear queue")}}async _onAddItemToQueue(t){const e=t.detail;try{await this._callService("queue_add",{uri:e.uri,title:e.title||"",service:e.service||"",artist:e.artist||"",album:e.album||"",albumart:e.albumart||""}),this._showToast("Added to queue")}catch(t){console.error("[volumio-panel] Add to queue failed:",t)}}async _onQueueRemove(t,e){t.stopPropagation();const i=this._queue[e];try{await this._callService("queue_remove",{index:e}),this._showToast("Removed from queue","undo_queue_remove"),this._toastUndoData={item:i,index:e}}catch(t){console.error("[volumio-panel] Queue remove failed:",t)}}_onQueueContextMenu(t,e,i){t.preventDefault(),t.stopPropagation(),this._ctxTarget={...e,index:i,context:"queue"},this._ctxItems=this._buildContextItems("queue"),this._ctxX=t.clientX,this._ctxY=t.clientY,this._ctxOpen=!0}_onQueueSaveStart(){0!==this._queue.length&&(this._queueSaveName="",this._queueSaveOpen=!0,this.updateComplete.then(()=>{const t=this.shadowRoot?.querySelector(".save-dialog input");t&&t.focus()}))}async _onQueueSaveConfirm(){const t=this._queueSaveName.trim();if(t){this._queueSaveOpen=!1;try{await this._callService("save_queue_to_playlist",{name:t}),this._showToast(`Saved as playlist "${t}"`)}catch(t){console.error("[volumio-panel] Save playlist failed:",t),this._showToast("Failed to save playlist")}}}_onDragStart(t,e){t.preventDefault(),t.stopPropagation(),this._dragIndex=e,this._dragOverIndex=-1;const i=this._queue[e],s=t=>{const e=this.shadowRoot?.querySelector(".queue-list");if(!e)return;const i=e.querySelectorAll(".queue-item");let s=-1,o=1/0;i.forEach(e=>{const i=e.getBoundingClientRect(),a=i.top+i.height/2,r=Math.abs((t.clientY||t.touches?.[0]?.clientY||0)-a);r<o&&(o=r,s=Number(e.dataset.index))}),s!==this._dragOverIndex&&(this._dragOverIndex=s)},o=async()=>{document.removeEventListener("pointermove",s),document.removeEventListener("pointerup",o),document.removeEventListener("pointercancel",o);const t=$e(this._queue,i,e),a=Math.min(this._dragOverIndex,this._queue.length-1);if(this._dragIndex=-1,this._dragOverIndex=-1,t>=0&&a>=0&&t!==a)try{await this._callService("queue_move",{from_index:t,to_index:a})}catch(t){console.error("[volumio-panel] Queue move failed:",t)}};document.addEventListener("pointermove",s),document.addEventListener("pointerup",o),document.addEventListener("pointercancel",o)}async _onContextMenuRequest(t){t.stopPropagation();const e=t.detail;if(this._ctxTarget=e,this._ctxItems=this._buildContextItems(e.context||"track"),this._ctxItems.length){this._ctxX=e.x,this._ctxY=e.y,this._ctxOpen=!0;try{const t=await this._callService("playlist_list",{}),e=t?.response?.playlists||[];this._ctxPlaylists=e.map(t=>({key:t,label:t}))}catch{this._ctxPlaylists=[]}}}_buildContextItems(t){const e=this._aiOffered&&!(this._aiHere&&!0!==this._aiStatus?.starts);return to({...this._ctxTarget,context:t},{aiRadio:e})}async _onContextAction(t){const{action:e,playlist:i}=t.detail,s=this._ctxTarget;if(s)try{switch(e){case"play":if("playlist"===s.context&&s.title)await this._playNow("playlist_play",{name:s.title});else if("queue"===s.context&&null!=s.index){const t=$e(this._queue,s,s.index);t>=0&&await this._callService("queue_play_index",{index:t})}else await this._playNow("replace_and_play",{uri:s.uri,title:s.title||"",service:s.service||"",artist:s.artist||"",album:s.album||"",albumart:s.albumart||"",type:s.type||"song"});break;case"play_next":{const t="album"===s.context||"album"===s.type,e=t?(this._browseItems||[]).filter(t=>t&&("song"===t.type||"track"===t.type)):[s];if(0===e.length)break;const i=await this._placeSongs(e.map(e=>({...e,service:e.service||this._browseContext?.service,album:e.album||(t?this._browseContext?.title:"")})),()=>(this._adapter.getState().queuePosition??-1)+1);this._showToast(i?1===e.length?"Playing next":`Queued ${i} tracks next`:"Added to queue");break}case"ai_radio":this._startAiRadio(s);break;case"add_to_queue":await this._callService("queue_add",{uri:s.uri,title:s.title||"",service:s.service||"",artist:s.artist||"",album:s.album||"",albumart:s.albumart||""}),this._showToast("Added to queue");break;case"add_to_favorites":await this._callService("favorites_add",{uri:s.uri,title:s.title||"",service:s.service||""}),this._showToast("Added to favorites");break;case"add_to_playlist":if("__new__"===i){const t=prompt("New playlist name:");t&&(await this._callService("playlist_create",{name:t}),await this._callService("playlist_add_track",{name:t,uri:s.uri,service:s.service||""}),this._showToast(`Added to "${t}"`))}else i&&(await this._callService("playlist_add_track",{name:i,uri:s.uri,service:s.service||""}),this._showToast(`Added to "${i}"`));break;case"go_to_album":if(s.album||s.title||s.albumUri){let t="",e="";("album"===s.context||"album_card"===s.context||"album"===s.type)&&s.uri?t=s.uri:s.albumUri?t=s.albumUri:s.album&&ts(s)?(e=s.uri,t=s.artist?Xi(s.artist,s.album):""):"mpd"===s.service&&s.artist&&s.album&&(t=Xi(s.artist,s.album));const i=s.album||s.title||"",o=s.service||"";let a;this._searchQuery||this._searchTrail.length>0?(a=this._searchTrail.length>0?[...this._searchTrail]:[{title:`Search "${this._searchQuery}"`,uri:"__search__",view:"search"}],1===a.length&&o&&a.push({title:Do(o),uri:"__source__",view:"source"}),a.push({title:i,uri:t,view:"album-detail",service:o})):(a=[],"album_card"===s.context&&t&&(this._browseStack=[...this._browseStack,{uri:t,title:i}])),this._enterAlbumDetail({title:i,artist:s.artist||"",albumart:s.albumart||"",uri:t,service:o,searchTrail:a,skipLoad:!t,song:e})}break;case"go_to_artist":if(s.artist){const t=s.service||"",e=`globalUriArtist/${s.artist}`,i=this._activeView,o="now-playing"===i?"Now Playing":"Browse";this._enterArtistDetail({artist:s.artist,uri:e,service:t,searchTrail:[{title:o,uri:"__origin__",view:"now-playing"===i?"now-playing":"browse"},{title:s.artist,uri:e,view:"artist-detail",service:t}]})}break;case"remove":if("queue"===s.context&&null!=s.index){const t=$e(this._queue,s,s.index);if(t<0)break;await this._callService("queue_remove",{index:t}),this._showToast("Removed from queue","undo_queue_remove"),this._toastUndoData={item:s,index:t}}break;case"enqueue":"playlist"===s.type&&s.title&&(await this._callService("playlist_enqueue",{name:s.title}),this._showToast(`Playlist "${s.title}" added to queue`));break;case"delete_playlist":s.title&&(await this._callService("playlist_delete",{name:s.title}),this._showToast(`Playlist "${s.title}" deleted`),"playlists"===this._activeView&&this._loadPlaylists());break;case"remove_favorite":await this._callService("favorites_remove",{uri:s.uri,service:s.service||void 0}),this._showToast("Removed from favorites"),"favorites"===this._activeView&&this._loadFavorites(),setTimeout(()=>this._checkFavorite(),500)}}catch(t){console.error("[volumio-panel] Context action failed:",t),this._showToast("Action failed")}}_showToast(t,e=null){this._toastMessage=t,this._toastUndo=e,this._toastOpen=!0}_takeQueue(t){this._queue=t||[];for(const t of this._queueWaits.splice(0))t(!0)}_placeSongs(t,e){const i=this._queueWaits,s=this._placing.then(()=>async function(t,{rows:e,add:i,move:s,changed:o,place:a,waitMs:r}){const n=t=>e().filter(e=>ke(e,t)).length,l=ke(e().at(-1),t[0]),c=t.map((t,e)=>n(t)-(l&&0===e?1:0));for(const e of l?t.slice(1):t)await i(e);let d=-1;for(const[i,l]of t.entries()){for(const t=Date.now()+r;n(l)<=c[i];)if(!await o(t-Date.now()))return i;const u=e(),h=$e(u,l,u.length),p=i?$e(u,t[i-1],d):-1,m=p<0?a():p+1;if(d=h,!(h<=m)){await s(h,m),d=m;for(const t=Date.now()+r;e()===u||!ke(e()[m],l);)if(!await o(t-Date.now()))return i}}return t.length}(t,{rows:()=>this._queue,add:t=>this._callService("queue_add",{uri:t.uri,title:t.title||t.name||"",service:t.service||"",artist:t.artist||"",album:t.album||"",albumart:t.albumart||""}),move:(t,e)=>this._callService("queue_move",{from_index:t,to_index:e}),changed:t=>new Promise(e=>{const s=setTimeout(()=>{i.splice(i.indexOf(o),1),e(!1)},Math.max(0,t)),o=t=>{clearTimeout(s),e(t)};i.push(o)}),place:e,waitMs:this._placeMs}));return this._placing=s.catch(()=>{}),s}async _onToastUndo(t){const{action:e}=t.detail;if("undo_queue_remove"===e&&this._toastUndoData){const{item:t,index:e}=this._toastUndoData;this._toastUndoData=null;try{await this._placeSongs([t],()=>e)||this._showToast("Added to queue")}catch(t){console.error("[volumio-panel] Undo failed:",t)}}}_getDefaultClickAction(){return this._settingClickAction}_onBreadcrumbClick(t){const{index:e}=t.detail;this._browseStack=this._browseStack.slice(0,e+1);const i=this._browseStack[this._browseStack.length-1];"browse"!==this._activeView&&(this._activeView="browse"),this._loadBrowseItems(i.uri)}async _onSearch(t){const{query:e}=t.detail;if(e&&!(e.length<2)&&this._adapter.ready){this._searchQuery||this._pushHistorySentinel(),this._searchQuery=e,this._searchLoading=!0,this._searchResults=null,this._searchTrail=[],"album-detail"!==this._activeView&&"artist-detail"!==this._activeView||(this._activeView="browse");try{const t=await this._askList("search","search",{query:e});if(!t||this._searchQuery!==e)return;this._searchResults=t.response||t}catch(t){if(console.error("[volumio-panel] Search failed:",t),this._searchQuery!==e)return;this._searchResults=null}this._searchLoading=!1}}_onSearchClear(){this._sentinelArmed=!1,this._searchQuery="",this._searchResults=null,this._searchLoading=!1,this._searchTrail=[]}_onSearchBreadcrumbClick(t){const{index:e}=t.detail,i=this._searchTrail[e];if(i)if("now-playing"===i.view)this._activeView="now-playing",this._searchTrail=[];else if("search"===i.view||"browse"===i.view||0===e)this._activeView="browse",this._searchTrail=[];else if("artist-detail"===i.view)this._enterArtistDetail({artist:i.title,uri:i.uri,service:i.service||"",searchTrail:this._searchTrail.slice(0,e+1),pushHistory:!1});else if("album-detail"===i.view){const t=this._browseContext?.artist||"";this._enterAlbumDetail({title:i.title,artist:t,albumart:this._browseContext?.albumart||"",uri:i.uri,service:i.service||"",searchTrail:this._searchTrail.slice(0,e+1),pushHistory:!1})}}async _onCommand(t){const{command:e,value:i}=t.detail;if("unavailable"!==this._adapter.getState().state)try{switch(e){case"play_pause":await this._adapter.playPause();break;case"next":await this._adapter.next();break;case"prev":await this._adapter.prev();break;case"seek":{const e=await this._adapter.seek(i);t.detail.onOutcome?.(e);break}case"volume_set":await this._adapter.setVolume(i);break;case"mute_toggle":await this._adapter.toggleMute();break;case"shuffle_set":await this._adapter.setShuffle(i);break;case"repeat_set":await this._adapter.setRepeat(i);break;default:console.warn("[volumio-panel] Unknown command:",e)}}catch(i){console.error("[volumio-panel] Command failed:",e,i),"seek"===e&&t.detail.onOutcome?.("failed")}}_serviceOf({uri:t,source:e}){return e&&"mpd"!==e&&/^https?:/i.test(t)?e:this._queue.find(e=>e?.uri===t)?.service||e||""}async _checkFavorite(){if(this._adapter.ready)try{const t=await this._adapter.call("favorites_list"),e=Vo(t)?this._favoritesCache:t.response?.items||[];this._favoritesCache=e;const i=this._adapter.getState();this._isFavorite=!(!i.uri||!e.some(t=>t?.uri===i.uri))}catch(t){console.error("[volumio-panel] favorites_list failed:",t)}}async _onToggleFavorite(){const t=this._adapter.getState();if(!this._adapter.ready||!t.uri)return;const e=this._isFavorite;this._isFavorite=!e;try{e?await this._callService("favorites_remove",{uri:t.uri,service:this._serviceOf(t)}):await this._callService("favorites_add",{uri:t.uri,title:t.title,service:this._serviceOf(t)}),setTimeout(()=>this._checkFavorite(),500)}catch(t){console.error("[volumio-panel] Favorite toggle failed:",t),this._isFavorite=e}}_onKeyDown(t){const e=t.composedPath?.()?.[0]||t.target;if("INPUT"===e.tagName||"TEXTAREA"===e.tagName)return;if(t.defaultPrevented)return;if(!this.isConnected||this._pin?.asks)return;const i=this._adapter.getState();if("unavailable"!==i.state)switch(t.key){case" ":t.preventDefault(),this._onCommand({detail:{command:"play_pause"}});break;case"ArrowRight":if(t.shiftKey)t.preventDefault(),this._onCommand({detail:{command:"next"}});else{t.preventDefault();const e=(i.position||0)+10;this._onCommand({detail:{command:"seek",value:e}})}break;case"ArrowLeft":if(t.shiftKey)t.preventDefault(),this._onCommand({detail:{command:"prev"}});else{t.preventDefault();const e=Math.max(0,(i.position||0)-10);this._onCommand({detail:{command:"seek",value:e}})}break;case"ArrowUp":t.preventDefault();{const t=Math.min(100,i.volume+2);this._onCommand({detail:{command:"volume_set",value:t}})}break;case"ArrowDown":t.preventDefault();{const t=Math.max(0,i.volume-2);this._onCommand({detail:{command:"volume_set",value:t}})}break;case"m":case"M":this._onCommand({detail:{command:"mute_toggle"}});break;case"s":case"S":this._onCommand({detail:{command:"shuffle_set",value:!i.shuffle}});break;case"r":case"R":{const t=i.repeat,e="off"===t?"all":"all"===t?"one":"off";this._onCommand({detail:{command:"repeat_set",value:e}})}break;case"/":t.preventDefault(),this.shadowRoot?.querySelector("volumio-top-bar")?.shadowRoot?.querySelector(".search-field input")?.focus();break;case"Escape":this._searchQuery&&this._onSearchClear(),this._showNavFlyout=!1}}});
