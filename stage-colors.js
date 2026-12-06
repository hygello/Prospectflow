/* Shared ProspectFlow stage palette. Change stage colours here once. */
(function(){
  const colors = Object.freeze({
    new:"#94A3B8",
    qualified:"#FACC15",
    contacted:"#F97316",
    replied:"#34D399",
    customer:"#A78BFA",
    not_interested:"#52525B"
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