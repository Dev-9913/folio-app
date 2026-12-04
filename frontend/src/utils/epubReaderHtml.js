// epub.js + JSZip are inlined (not loaded from a CDN) so books open offline.
import { JSZIP_SRC, EPUBJS_SRC } from '../vendor/readerLibs'

export function buildReaderHtml() {
  return `<!DOCTYPE html>
<html>
<head>
<meta charset="UTF-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=5, user-scalable=yes"/>
<script>${JSZIP_SRC}</script>
<script>${EPUBJS_SRC}</script>
<style>
  *{margin:0;padding:0;box-sizing:border-box}
  html,body{width:100%;height:100%;overflow:hidden;background:#0D0D0E}
  #viewer{width:100vw;height:100vh;transform-origin:top left;will-change:transform}
  #viewer iframe{border:none !important}
  ::selection{background:rgba(232,168,56,0.3)}
</style>
</head>
<body>
<div id="viewer"></div>
<script>
(function(){
  var rn = function(d){ try{ window.ReactNativeWebView.postMessage(JSON.stringify(d)) }catch(e){} }
  var IS_DEBUG = false; // Set to true if you need to debug rendering issues
  var log = function(msg){ if(IS_DEBUG) rn({type:'debug', msg: msg}) }

  var book, rendition
  var locationsReady   = false
  var pendingSeekPct   = null
  var pendingHighlights = null
  var activeHighlights  = {}
  var currentCfi        = null

  var THEMES = {
    dark:  {background:'#0D0D0E',color:'#ECEAE6','line-height':'1.75','user-select':'text','-webkit-user-select':'text'},
    light: {background:'#F8F4ED',color:'#1A1410','line-height':'1.75','user-select':'text','-webkit-user-select':'text'},
    sepia: {background:'#F5EBCF',color:'#2C1810','line-height':'1.75','user-select':'text','-webkit-user-select':'text'}
  }
  var BG = { dark:'#0D0D0E', light:'#F8F4ED', sepia:'#F5EBCF' }

  window.initReader = function(b64, savedCfi, theme, fontSize, topInset, bookId, cachedLocs){
    if(!b64){ rn({type:'error',msg:'No EPUB data'}); return }
    if(book){ try{ book.destroy() }catch(e){} }

    var bg = BG[theme] || '#0D0D0E'
    document.body.style.background = bg
    document.getElementById('viewer').style.background = bg

    var binary = atob(b64)
    var bytes   = new Uint8Array(binary.length)
    for(var i=0;i<binary.length;i++) bytes[i]=binary.charCodeAt(i)

    var safeTop = topInset || 0
    var coverBuffer = bytes.buffer.slice(0)

    var renderWidth = document.documentElement.clientWidth;
    var renderHeight = Math.floor(window.innerHeight - safeTop)

    log('INIT: renderWidth='+renderWidth+' renderHeight='+renderHeight+' safeTop='+safeTop)

    book      = ePub(bytes.buffer)
    rendition = book.renderTo('viewer',{
      width:          renderWidth,
      height:         renderHeight,
      flow:           'paginated',
      spread:         'none',
      minSpreadWidth: 9999
    })

    var viewerEl = document.getElementById('viewer')
    viewerEl.style.marginTop = safeTop + 'px'
    viewerEl.style.height    = renderHeight + 'px'
    viewerEl.style.width     = renderWidth + 'px'

    rendition.themes.register('dark',  {body: THEMES.dark})
    rendition.themes.register('light', {body: THEMES.light})
    rendition.themes.register('sepia', {body: THEMES.sepia})
    rendition.themes.select(theme || 'dark')
    rendition.themes.fontSize((fontSize||17)+'px')

    currentCfi = savedCfi || null
    rendition.display(savedCfi || undefined)

    locationsReady = false

    book.ready.then(function(){
      if (cachedLocs && cachedLocs.length > 10) {
        book.locations.load(cachedLocs)
        return 'loaded'
      } else {
        return book.locations.generate(1600)
      }
    }).then(function(result){
      if(locationsReady) return
      locationsReady = true
      if (result === 'loaded') {
        rn({type:'locations_ready'})
      } else {
        rn({type:'locations_generated', data: book.locations.save()})
      }
      if(pendingHighlights){ restoreHLs(pendingHighlights); pendingHighlights = null }
      if(pendingSeekPct !== null){ doSeek(pendingSeekPct); pendingSeekPct = null }
    })

// TOC extraction — runs independently of locations
    book.loaded.navigation.then(function(nav){
      if(!nav || !nav.toc) return
      var toc = nav.toc.map(function(item){
        return {
          label: (item.label || '').trim(),
          href:  item.href,
      // Include subitems if present (nested chapters)
          subitems: (item.subitems || []).map(function(sub){
            return { label: (sub.label || '').trim(), href: sub.href }
          })
        }
      }).filter(function(item){ return item.label && item.href })
      if(toc.length > 0) rn({type:'toc', toc: toc})
    })

    book.loaded.metadata
      .then(function(meta){
        if(!meta) return
        var title  = (meta.title   || '').trim()
        var author = (meta.creator || meta.author || '').trim()
        if(title || author){ rn({type:'metadata', title:title, author:author}) }
      }).catch(function(){})

    // ── Cover extraction ──────────────────────────────────────────────────
    function resolvePath(base, rel){
      if(!rel) return null
      if(rel.startsWith('http')||rel.startsWith('data:')) return rel
      if(rel.startsWith('/')) return rel.slice(1)
      var dir   = base.includes('/') ? base.substring(0,base.lastIndexOf('/')+1) : ''
      var parts = (dir+rel).split('/')
      var out   = []
      for(var i=0;i<parts.length;i++){
        if(parts[i]==='..') out.pop()
        else if(parts[i]!=='.') out.push(parts[i])
      }
      return out.join('/')
    }

    function blobToDataUrl(blob){
      return new Promise(function(resolve,reject){
        var fr = new FileReader()
        fr.onloadend = function(){ if(fr.result&&fr.result.length>100) resolve(fr.result); else reject('empty') }
        fr.onerror   = reject
        fr.readAsDataURL(blob)
      })
    }

    function fetchUrl(url){
      return fetch(url,{
        headers:{
          'User-Agent':'Mozilla/5.0',
          'Referer':'https://standardebooks.org/',
          'Accept':'image/jpeg,image/png,*/*'
        }
      }).then(function(r){ return r.blob() }).then(blobToDataUrl)
    }

    function jsZipFallback(buffer){
      if(typeof JSZip==='undefined') return Promise.reject('no JSZip')
      return JSZip.loadAsync(buffer).then(function(zip){
        return zip.file('META-INF/container.xml').async('string').then(function(xml){
          var doc  = new DOMParser().parseFromString(xml,'text/xml')
          var rf   = doc.querySelector('rootfile')
          if(!rf) throw new Error('no rootfile')
          var opfPath  = rf.getAttribute('full-path')
          var basePath = opfPath.substring(0,opfPath.lastIndexOf('/')+1)
          return zip.file(opfPath).async('string').then(function(opfXml){
            return {zip:zip, opfXml:opfXml, basePath:basePath}
          })
        })
      }).then(function(ctx){
        var zip=ctx.zip, basePath=ctx.basePath
        var opfDoc    = new DOMParser().parseFromString(ctx.opfXml,'text/xml')
        var coverPath = null
        var metaCover = opfDoc.querySelector("meta[name='cover']")
        if(metaCover){
          var coverId   = metaCover.getAttribute('content')
          var coverItem = opfDoc.querySelector("item[id='"+coverId+"']")
          if(coverItem) coverPath = coverItem.getAttribute('href')
        }
        if(!coverPath){
          var items = opfDoc.querySelectorAll('item')
          for(var i=0;i<items.length;i++){
            var id2   = (items[i].getAttribute('id')         ||'').toLowerCase()
            var props = (items[i].getAttribute('properties') ||'').toLowerCase()
            var mt    = (items[i].getAttribute('media-type') ||'').toLowerCase()
            if((id2.indexOf('cover')>=0||props.indexOf('cover-image')>=0)&&mt.indexOf('image')>=0){
              coverPath = items[i].getAttribute('href'); break
            }
          }
        }
        if(!coverPath) throw new Error('no cover found')
        return readFromZip(zip,resolvePath(basePath,coverPath))
      })
    }

    function readFromZip(zip,exactPath){
      exactPath = exactPath.split('?')[0].split('#')[0]
      var f = zip.file(exactPath)
      if(!f){
        var name = exactPath.split('/').pop()
        var keys = Object.keys(zip.files)
        for(var i=0;i<keys.length;i++){ if(keys[i].endsWith(name)){ f=zip.file(keys[i]); break } }
      }
      if(!f) throw new Error('file not in zip: '+exactPath)
      return f.async('base64').then(function(b64){
        var ext  = exactPath.split('.').pop().toLowerCase()
        var mime = ext==='png'?'image/png':ext==='svg'?'image/svg+xml':'image/jpeg'
        return 'data:'+mime+';base64,'+b64
      })
    }

    Promise.resolve()
      .then(function(){ return book.coverUrl ? book.coverUrl() : null })
      .then(function(url){ if(url&&url.length>5) return fetchUrl(url); throw new Error('no coverUrl') })
      .catch(function(){ return jsZipFallback(coverBuffer) })
      .then(function(dataUrl){ if(dataUrl) rn({type:'cover', dataUrl:dataUrl}) })
      .catch(function(){})

    rendition.on('relocated', function(loc){
      // A settled page turn (not selection drift) becomes the new pinned offset
      if(!window.__folioSelActive && window.__folioRecordPin) window.__folioRecordPin()
      currentCfi = loc.start.cfi
      var pct = locationsReady
        ? Math.round((book.locations.percentageFromCfi(loc.start.cfi)||0)*100)
        : 0
      rn({type:'progress', cfi:loc.start.cfi, percentage:pct})
    })

    // ── RENDERED — log everything about the spine item ────────────────────
    rendition.on("rendered", function(section){
      log("RENDERED KEYS = " + Object.keys(section).join(","));
      log("SECTION = " + JSON.stringify({
          idref: section.idref,
          href: section.href,
          index: section.index,
          canonical: section.canonical
      }));
    });

    // ── CONTENT HOOK — log what href we detect ────────────────────────────
    rendition.hooks.content.register(function(contents){
      var doc = contents.document

      // Base styles — minimal overrides only
      var style = doc.createElement('style')
      style.innerHTML = \`
          img, svg { max-width: 100% !important; height: auto !important; }
      \`
      doc.head.appendChild(style)

      // Temporary Standard Ebooks frontmatter fix
      var fixFrontmatter = doc.createElement("style");
      fixFrontmatter.innerHTML = \`
      section.epub-type-contains-word-titlepage h1,
      section.epub-type-contains-word-titlepage p,
      section.epub-type-contains-word-imprint h2,
      section.epub-type-contains-word-colophon h2 {
          display: none !important;
          position: static !important;
          left: auto !important;
          right: auto !important;
          top: auto !important;
      }
      \`;
      doc.head.appendChild(fixFrontmatter);

      // ── Selection: easier to start, never breaks across pages ────────────
      // 1. Selection styling + force selectable text (SE links/sections block it)
      var selStyle = doc.createElement('style')
      selStyle.innerHTML = '* { -webkit-user-select: text !important; user-select: text !important; -webkit-touch-callout: default !important; } a { -webkit-user-drag: none; } ::selection { background: rgba(244,185,66,0.35) !important; }'
      doc.head.appendChild(selStyle)

      // 2. Page pin — dragging a selection handle toward the page edge makes
      //    the paginated container auto-scroll sideways, leaving the view stuck
      //    between two pages. We remember the settled page offset, hold it for
      //    as long as a selection exists, and snap back when it is cleared.
      function getContainer(){
        return (rendition && rendition.manager && rendition.manager.container) || null
      }
      function scrollEl(){ return doc.scrollingElement || doc.documentElement }
      function hasSelection(){
        var sel = doc.getSelection()
        return !!(sel && sel.toString().length > 0)
      }
      window.__folioRecordPin = function(){
        var c = getContainer(), se = scrollEl()
        window.__folioPin = { c: c ? c.scrollLeft : 0, d: se ? se.scrollLeft : 0 }
      }
      window.__folioRestorePin = function(){
        var P = window.__folioPin
        if(!P) return
        var c = getContainer(), se = scrollEl()
        if(c  && c.scrollLeft  !== P.c) c.scrollLeft  = P.c
        if(se && se.scrollLeft !== P.d) se.scrollLeft = P.d
      }
      var restorePin = window.__folioRestorePin
      var cont = getContainer()
      if(cont && !cont.__folioPinBound){
        cont.__folioPinBound = true
        cont.addEventListener('scroll', function(){ if(window.__folioSelActive) window.__folioRestorePin() }, {passive:true})
      }
      doc.addEventListener('scroll', function(){ if(hasSelection()) restorePin() }, {passive:true})
      doc.addEventListener('touchstart', function(){
        if(!hasSelection()){ window.__folioSelActive = false; window.__folioRecordPin() }
      }, {passive:true, capture:true})
      if(!window.__folioPin) window.__folioRecordPin()

      // 3. Clamp — if the selection spills onto the previous/next page, trim it
      //    back to what is actually visible on the current page.
      function clampSelection(sel){
        // Skip clamping if zoomed. Panning the view via selection drag is expected here.
        if (window.currentScale && window.currentScale > 1.05) return;
        
        try{
          if(!sel || sel.rangeCount === 0) return
          var range = sel.getRangeAt(0)
          var frame = contents.window && contents.window.frameElement
          if(!frame) return
          var fr = frame.getBoundingClientRect()
          var pad = 4
          var leftEdge  = -fr.left + pad
          var rightEdge = window.innerWidth - fr.left - pad
          var rects = Array.prototype.slice.call(range.getClientRects()).filter(function(r){ return r.width > 0 && r.height > 0 })
          if(!rects.length) return
          var visible = rects.filter(function(r){ return r.left < rightEdge && r.right > leftEdge })
          if(!visible.length) return
          var first = visible[0], last = visible[visible.length - 1]
          var overEnd   = rects.some(function(r){ return r.left >= rightEdge }) || last.right  > rightEdge + 2
          var overStart = rects.some(function(r){ return r.right <= leftEdge }) || first.left < leftEdge - 2
          var changed = false
          if(overEnd){
            var cr = doc.caretRangeFromPoint(Math.min(last.right, rightEdge) - 1, last.top + last.height / 2)
            if(cr){ range.setEnd(cr.startContainer, cr.startOffset); changed = true }
          }
          if(overStart){
            var cs = doc.caretRangeFromPoint(Math.max(first.left, leftEdge) + 1, first.top + first.height / 2)
            if(cs){ range.setStart(cs.startContainer, cs.startOffset); changed = true }
          }
          if(changed){ sel.removeAllRanges(); sel.addRange(range) }
        }catch(e){}
      }

      // 4. Debounced emit — the old code posted on EVERY selectionchange, so the
      //    AI sheet opened mid-drag and stole the touch from the selection handles.
      //    Now RN hears about the selection only once it has been stable.
      var selTimer = null
      var lastSelKey = ''
      function emitSelection(){
        var sel  = doc.getSelection()
        var text = sel ? sel.toString().trim() : ''
        if(text.length < 2){ lastSelKey = ''; return }
        clampSelection(sel)
        text = sel.toString().trim()
        if(text.length < 2) return
        try{
          var cfiRange = contents.cfiFromRange(sel.getRangeAt(0))
          var key = cfiRange + '|' + text
          if(key === lastSelKey) return
          lastSelKey = key
          rn({type:'selection', text:text, cfi:cfiRange, isHighlighted:!!activeHighlights[cfiRange]})
        }catch(e){}
      }
      doc.addEventListener('selectionchange', function(){
        var sel  = doc.getSelection()
        var text = sel ? sel.toString().trim() : ''
        clearTimeout(selTimer)
        if(text.length > 0){
          window.__folioSelActive = true
          restorePin()
          if(text.length > 1) selTimer = setTimeout(emitSelection, 400)
        } else {
          window.__folioSelActive = false
          restorePin()   // undo any sideways drift the selection caused
          // Tell RN the selection is gone so it can hide the selection toolbar
          if(lastSelKey) rn({type:'selectionCleared'})
          lastSelKey = ''
        }
      })

      // Touch handler
      var tX=0,tY=0,tT=0,tMoved=false
      doc.addEventListener('touchstart',function(e){
        if(e.touches.length===1){tX=e.touches[0].clientX;tY=e.touches[0].clientY;tT=Date.now();tMoved=false}
      },{passive:true})
      doc.addEventListener('touchmove',function(e){
        if(e.touches.length===1&&(Math.abs(e.touches[0].clientX-tX)>8||Math.abs(e.touches[0].clientY-tY)>8)) tMoved=true
      },{passive:true})
      doc.addEventListener('touchend',function(e){
        var sel = doc.getSelection()
        if(sel&&sel.toString().trim().length>0){
          if(!tMoved&&Date.now()-tT<300){ try{ sel.removeAllRanges() }catch(e){} }
          return
        }
        var dx=e.changedTouches[0].clientX-tX, adx=Math.abs(dx)
        var ady=Math.abs(e.changedTouches[0].clientY-tY), dt=Date.now()-tT
        if(adx>50&&ady<60&&dt<500){ if(window.currentScale<=1.05){ dx<0?rendition.next():rendition.prev() } }
        else if(!tMoved&&dt<300){ rn({type:'tap'}) }
      },{passive:true})
    })

    // ── Pinch zoom ────────────────────────────────────────────────────────
    var viewer=document.getElementById('viewer')
    var scale=1; window.currentScale=1
    var tx=0,ty=0,pinching=false,pinchD0=0,pinchS0=1,pmx=0,pmy=0
    function dist(t){ return Math.hypot(t[0].clientX-t[1].clientX,t[0].clientY-t[1].clientY) }
    function applyT(){
      var mx=Math.max(0,(scale-1)*window.innerWidth/2),my=Math.max(0,(scale-1)*window.innerHeight/2)
      tx=Math.min(mx,Math.max(-mx,tx)); ty=Math.min(my,Math.max(-my,ty))
      viewer.style.transform='translate('+tx+'px,'+ty+'px) scale('+scale+')'
      window.currentScale=scale
    }
    document.addEventListener('touchstart',function(e){
      if(e.touches.length===2){pinching=true;pinchD0=dist(e.touches);pinchS0=scale;pmx=(e.touches[0].clientX+e.touches[1].clientX)/2;pmy=(e.touches[0].clientY+e.touches[1].clientY)/2;e.preventDefault()}
    },{passive:false})
    document.addEventListener('touchmove',function(e){
      if(e.touches.length===2&&pinching){e.preventDefault();var ns=Math.min(3,Math.max(1,pinchS0*dist(e.touches)/pinchD0));var ds=ns-scale;tx-=ds*(pmx-window.innerWidth/2);ty-=ds*(pmy-window.innerHeight/2);scale=ns;applyT()}
    },{passive:false})
    document.addEventListener('touchend',function(e){
      if(pinching&&e.touches.length<2){pinching=false;if(scale<1.08){scale=1;tx=0;ty=0;applyT()}}
    })
    var lastTap=0
    document.addEventListener('touchend',function(e){
      if(e.touches.length>0) return
      var now=Date.now(); if(now-lastTap<280&&scale>1.05){scale=1;tx=0;ty=0;applyT()} lastTap=now
    })
  }

  function doSeek(pct){
    try{
      var cfi = book.locations.cfiFromPercentage(Math.min(1,Math.max(0,pct/100)))
      if(cfi) rendition.display(cfi)
    }catch(e){}
  }

  function restoreHLs(cfis){
    cfis.forEach(function(cfi){
      try{
        rendition.annotations.highlight(cfi,{},(e)=>{},'hl-user',{'fill':'rgba(232,168,56,0.40)'})
        activeHighlights[cfi]=true
      }catch(e){}
    })
  }
    

  window.clearTextSelection = function(){
    try{
      var frames = document.querySelectorAll('#viewer iframe')
      for(var i = 0; i < frames.length; i++){
        var d = frames[i].contentDocument
        if(d && d.getSelection) d.getSelection().removeAllRanges()
      }
    }catch(e){}
    window.__folioSelActive = false
    if(window.__folioRestorePin) window.__folioRestorePin()
  }

  window.epubNext = function(){ rendition&&rendition.next() }
  window.epubPrev = function(){ rendition&&rendition.prev() }

  window.epubTheme = function(th){
    if(!rendition) return
    var bg = BG[th] || '#0D0D0E'
    document.body.style.background = bg
    document.getElementById('viewer').style.background = bg
    rendition.themes.select(th)
    var cfi = currentCfi || undefined
    setTimeout(function(){ try{ rendition.display(cfi) }catch(e){} }, 50)
  }

  window.epubFont = function(sz){
    if(!rendition) return
    rendition.themes.fontSize(sz+'px')
    var cfi = currentCfi || undefined
    setTimeout(function(){ try{ rendition.display(cfi) }catch(e){} }, 50)
  }

  window.epubDisplay = function(cfi){ rendition&&rendition.display(cfi) }

  window.epubSeek = function(pct){
    if(!rendition) return
    if(locationsReady) doSeek(pct)
    else pendingSeekPct = pct
  }

  window.epubHighlight = function(cfi){
    try{ rendition.annotations.highlight(cfi,{},(e)=>{},'hl-user',{'fill':'rgba(232,168,56,0.40)'}); activeHighlights[cfi]=true }catch(e){}
  }
  window.epubRemoveHighlight = function(cfi){
    try{ rendition.annotations.remove(cfi,'highlight'); delete activeHighlights[cfi] }catch(e){}
  }

  window.epubRestoreHighlights = function(cfisJson){
    try{
      var cfis = JSON.parse(cfisJson)
      if(locationsReady) restoreHLs(cfis)
      else pendingHighlights = cfis
    }catch(e){}
  }

  // ── In-book search ────────────────────────────────────────────────────────
  // Searches all spine items sequentially to prevent memory spikes on mobile
  // Results are sent back via postMessage({ type:'searchResults', results:[...] })
  window.searchBook = async function(query) {
    if(!book || !query || query.trim().length < 2) {
      rn({ type:'searchResults', results:[], query:query })
      return
    }
    rn({ type:'searchStart', query:query })

    var q = query.trim().toLowerCase()
    var finalResults = []

    try {
      // Process sequentially to prevent memory spikes (OOM crashes)
      for (var i = 0; i < book.spine.length; i++) {
        var section = book.spine.get(i);
        await section.load(book.load.bind(book));
        
        var found = section.find(q);
        if (found) {
          finalResults = finalResults.concat(found);
        }
        
        section.unload(); // Free memory immediately
        
        // Yield to the UI thread for 5ms to prevent the app from freezing
        await new Promise(function(resolve) { setTimeout(resolve, 5) });
      }
      
      // Cap at 200 results
      rn({ type:'searchResults', results: finalResults.slice(0, 200), query: query })
    } catch (err) {
      rn({ type:'searchResults', results:[], query:query, error:err.message })
    }
  }

  // Jump to a specific search result CFI and highlight it
  window.goToSearchResult = function(cfi) {
    if(!rendition || !cfi) return
    rendition.display(cfi).then(function() {
      // Clear previous search highlights then add new one
      try { rendition.annotations.remove(window._lastSearchCfi, 'highlight') } catch(e){}
      rendition.annotations.highlight(cfi, {}, function(){}, 'search-highlight', {
        'fill':         'rgba(255,200,0,0.45)',
        'fill-opacity': '1',
      })
      window._lastSearchCfi = cfi
    }).catch(function(){})
  }

  // Clear search highlights when search is dismissed
  window.clearSearchHighlight = function() {
    if(!rendition || !window._lastSearchCfi) return
    try { rendition.annotations.remove(window._lastSearchCfi, 'highlight') } catch(e){}
    window._lastSearchCfi = null
  }
})()
</script>
</body>
</html>`;
}