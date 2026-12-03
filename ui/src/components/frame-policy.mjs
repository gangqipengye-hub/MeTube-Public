// Visibility controls painting; focus controls continuous animation.
export function framePolicy({visible,pageVisible,blurred,lost=false,alive=true,dirty=true}){
 const paint=alive&&!lost&&visible&&pageVisible;
 return {paint:paint&&dirty,animate:paint&&!blurred};
}
export function wakeVisibleFrame(state,{pending,paint,request}){
 const policy=framePolicy(state);
 if(pending)return;
 if(policy.animate)request();
 else if(policy.paint)paint();
}
