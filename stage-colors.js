/* Shared ProspectFlow stage palette. Change stage colours here once. */
(function(){
  const colors = Object.freeze({
    new:"#8E8E93",
    qualified:"#C7C7CC",
    contacted:"#FFFFFF",
    replied:"#FF453A",
    customer:"#FF453A",
    not_interested:"#636366"
  });
  window.PF_STAGE_COLORS = colors;
  window.PFstageColor = function(status){
    const key=String(status||"new").toLowerCase().replaceAll(" ","_");
    return colors[key] || "#8A8A90";
  };
  window.PFstageBadge = function(status){
    const label=String(status||"new").replaceAll("_"," ").replace(/\b\w/g,z=>z.toUpperCase());
    const color=window.PFstageColor(status);
    return '<span class="pf-stage-pill" style="--stage-color:'+color+'">'+label+'</span>';
  };
})();
/* ProspectFlow redesign layer (black / white / red glass). Remove this block to switch it off. */
(function(){
  if(window.__pfRedesignLoader)return;window.__pfRedesignLoader=true;
  try{
    if(document.readyState==="loading"){document.write('<script src="./pf-redesign.js?v=2"><\/script>');}
    else{var s=document.createElement("script");s.src="./pf-redesign.js?v=2";document.head.appendChild(s);}
  }catch(e){}
})();
