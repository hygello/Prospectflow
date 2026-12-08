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
