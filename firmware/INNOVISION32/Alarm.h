#pragma once
#include <stdint.h>
struct Alarm {
  enum State {Ready,Countdown,Queued,Reported,Resolved} state=Ready;
  uint32_t since=0, ackAt=0, lastStrike=0, lastSpin=0, lastOK=0;
  bool ack=false, strike=false, spin=false, okUsed=false;
  unsigned serial=0;
  const char* cause="none";
  const char* stage() const {
    const char* names[]={"ready","countdown","queued","reported","resolved"};
    return names[state];
  }
  void begin(uint32_t t,const char* source,bool manual){
    if(state==Queued)return;
    if(state!=Countdown)serial++;
    cause=source; state=manual?Queued:Countdown; since=t;ack=false;
    spin=strike=false;
  }
  void ok(uint32_t t){
    if(state==Reported||state==Resolved)return;
    if(state==Ready){
      if(okUsed&&t-lastOK<30000)return;
      cause="ok_button"; serial++;
    }
    lastOK=t;okUsed=true;
    state=state==Countdown?Resolved:Reported;
    since=t;ack=false;
  }
  void motion(uint32_t t,float g,float dps){
    if(state!=Ready)return;
    if(dps>100){lastSpin=t;spin=true;}
    if(g>3.5f){
      if(strike && t-lastStrike<=60 && ((spin&&t-lastSpin<=250)||g>=6)){
        begin(t,"impact_rotation",false);return;
      }
      lastStrike=t;strike=true;
    }
  }
  void tick(uint32_t t){
    if(state==Countdown && t-since>=10000){state=Queued;since=t;}
    if((state==Reported||state==Resolved)&&t-since>=15000){state=Ready;cause="none";strike=spin=false;ack=false;}
  }
  void sent(uint32_t t){
    if(!ack&&state==Queued){ack=true;ackAt=t;}
  }
  struct Lights {bool green,yellow,red,buzz;};
  Lights outputs(uint32_t t,int zone) const {
    uint32_t age=t-since;
    if(state==Countdown){
      bool on=age%500<240;return {on,on,on,on};
    }
    if(state==Queued){
      uint32_t dt=t-ackAt;
      if(ack&&dt<1200){bool on=dt%400<190;return {on,on,on,on};}
      if(!ack && age<15000){bool on=age%1000<350;return {on,on,on,on};}
      return {false,!ack&&age%1000<500,true,zone==3&&t%500<160};
    }
    if((state==Resolved||state==Reported)&&age<2000&&zone!=3)return {age%500<300,false,false,false};
    return {zone==1,zone==2,zone==3,zone==3&&t%500<160};
  }
};
