#include "../firmware/INNOVISION32/Alarm.h"
#include <cassert>
#include <cstdio>
int main(){
 Alarm a;
 a.motion(5000,4.0,130);
 assert(a.state==Alarm::Ready);
 a.motion(5010,4.1,130);
 assert(a.state==Alarm::Countdown);
 for(unsigned t=5010;t<15010;t+=10){
   a.tick(t);
   auto out=a.outputs(t,0);
   assert(a.state==Alarm::Countdown && out.green==out.red && out.red==out.yellow && out.yellow==out.buzz);
 }
 a.tick(15010);assert(a.state==Alarm::Queued&&!a.ack);
 a.sent(15400);
 int beeps=0;bool before=false;
 for(unsigned t=15400;t<17500;t+=10){
   bool beep=a.outputs(t,0).buzz;
   if(beep&&!before)beeps++;
   before=beep;
   a.sent(t);
 }
 assert(beeps==3);
 a.ok(17500);assert(a.state==Alarm::Reported);
 a.tick(33000);assert(a.state==Alarm::Ready);
 a.begin(34000,"impact_rotation",false);a.ok(42000);
 a.tick(44500);assert(a.state==Alarm::Resolved);
 a.begin(45000,"button",true);assert(a.state==Alarm::Queued&&!a.ack);
 Alarm b;
 b.ok(2000);assert(b.state==Alarm::Reported);
 b.tick(18000);b.ok(18005);assert(b.state==Alarm::Ready);
 b.ok(33000);assert(b.state==Alarm::Reported);
 puts("PASS alarm timing, cancellation, manual SOS, three pulses, standalone OK and suppression");
}
