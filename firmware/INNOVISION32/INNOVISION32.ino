// Classic ESP32-WROOM-32 DevKit. USB JSON, optional local Wi-Fi. No external libraries.
#include <Arduino.h>
#include <Wire.h>
#include <WiFi.h>
#include <WebServer.h>
#include <mbedtls/md.h>
#include "Settings.h"
#include "Alarm.h"
constexpr int LED_G=25,LED_Y=26,LED_R=27, BUZZ=32, SOS_PIN=33, OK_PIN=14, TRIG_PIN=18,ECHO_PIN=19;
Alarm alarmBox;
struct Button {
  int pin; bool last,stable; uint32_t changed;
  bool pressed(uint32_t now){
    bool down=digitalRead(pin)==LOW;
    if(down!=last){last=down;changed=now;}
    if(stable!=last && now-changed>=40){stable=last;return stable;}
    return false;
  }
};
Button sos={SOS_PIN}, okKey={OK_PIN};
uint32_t lastIMU=0, lastProbe=0, lastFrame=0, lastTry=0, lastGood=0, lastHz=0;
unsigned seq=0,samples=0,hz=0;
bool imuOK=false;
float axes[6]={},peak=0,rangeM=0;
const char* echoState="waiting";
int zone=0;
String unitID,bootID,frame,line;
String incident(){
 return alarmBox.state==Alarm::Ready?String(""):unitID+"-"+bootID+"-"+String(alarmBox.serial);
}
const char* tf(bool b){return b?"true":"false";}
bool regWrite(byte r,byte v){
 Wire.beginTransmission(0x68); Wire.write(r); Wire.write(v); return Wire.endTransmission()==0;
}
bool regRead(byte r,byte n){
 Wire.beginTransmission(0x68);Wire.write(r);
 return Wire.endTransmission(false)==0 && Wire.requestFrom((uint8_t)0x68,(size_t)n,true)==n;
}
bool initIMU(){
 if(!regRead(0x75,1)||Wire.read()!=0x68)return false;
 return regWrite(0x6B,1)&&regWrite(0x1A,3)&&regWrite(0x1B,0x18)&&regWrite(0x1C,0x18);
}
int16_t read16(){uint16_t hi=Wire.read();return (int16_t)((hi<<8)|Wire.read());}
void sampleIMU(uint32_t t){
 if(!imuOK){if(t-lastTry>=2000){lastTry=t;imuOK=initIMU();}return;}
 if(!regRead(0x3B,14)){imuOK=false;lastTry=t;return;}
 float a=0,w=0;
 for(int i=0;i<3;i++){float x=read16()/2048.f;a+=x*x;axes[i]=x*9.80665f;}
 read16();
 for(int i=3;i<6;i++){float x=read16()/16.4f;w+=x*x;axes[i]=x;}
 a=sqrtf(a);peak=max(peak,a);samples++;lastGood=t;
 if(IMPACT_WATCH && t>3000)alarmBox.motion(t,a,sqrtf(w));
}
// Capture echo edges without blocking IMU sampling during the return flight.
volatile uint32_t echoRise=0, widthUs=0;
volatile bool armed=false,risingSeen=false;
void IRAM_ATTR echoEdge(){
 if(!armed)return;
 uint32_t us=micros();
 if(digitalRead(ECHO_PIN)){echoRise=us;risingSeen=true;}
 else if(risingSeen){widthUs=us-echoRise;armed=false;}
}
bool measuring=false;
uint32_t echoAt=0;
void ranging(uint32_t t){
 if(measuring && (!armed || t-lastProbe>=40)){
   armed=false;measuring=false;echoAt=t;
   uint32_t pulse=widthUs; rangeM=pulse*.0001715f;
   bool valid=pulse&&rangeM>=RANGE_MIN&&rangeM<=RANGE_MAX;
   echoState=!pulse?"no_echo":valid?"ok":"range";
   zone=!valid?0:rangeM<=RED_M+(zone==3?.04f:0)?3:rangeM<=YELLOW_M+(zone==2?.04f:0)?2:1;
 }
 if(t-lastProbe>=100){
   lastProbe=t; widthUs=0;risingSeen=false;measuring=armed=true;
   digitalWrite(TRIG_PIN,HIGH);delayMicroseconds(15);digitalWrite(TRIG_PIN,LOW);
 }
}
void makeFrame(uint32_t t, bool green,bool yellow,bool red,bool sound){
 char b[1200],imu[170]="",dist[30]="null";
 if(imuOK && t-lastGood<100 && lastGood)
  snprintf(imu,sizeof imu,",\"imu\":[%.3f,%.3f,%.3f,%.2f,%.2f,%.2f]",axes[0],axes[1],axes[2],axes[3],axes[4],axes[5]);
 if(rangeM>0)snprintf(dist,sizeof dist,"%.4f",rangeM);
 unsigned age=t-alarmBox.since;
 int seconds=alarmBox.state==Alarm::Countdown?10-age/1000:0;
 int n=snprintf(b,sizeof b,
 "{\"type\":\"telemetry\",\"product\":\"INNOVISION\",\"deviceId\":\"%s\",\"firmware\":\"ESP32-3.0\",\"boot\":\"%s\",\"seq\":%u,\"hz\":%u,\"peakG\":%.2f%s,"
 "\"incident\":\"%s\",\"stage\":\"%s\",\"trigger\":\"%s\",\"seconds\":%d,\"stageAge\":%u,\"smsAck\":%s,"
 "\"leds\":{\"green\":%s,\"yellow\":%s,\"red\":%s},\"buzzer\":%s,"
 "\"sensors\":[{\"id\":\"front-1\",\"model\":\"JSN-SR04T\",\"sector\":\"front\",\"output\":\"pulse\",\"x\":0,\"z\":-2.18,\"yaw\":0,\"beam\":%.1f,\"min\":%.3f,\"max\":%.3f,\"status\":\"%s\",\"distanceM\":%s,\"age\":%u}]}",
 unitID.c_str(),bootID.c_str(),seq++,hz,peak,imu,incident().c_str(),alarmBox.stage(),alarmBox.cause,seconds,age,tf(alarmBox.ack),tf(green),tf(yellow),tf(red),tf(sound),BEAM_DEG,RANGE_MIN,RANGE_MAX,echoState,dist,t-echoAt);
 if(n>0&&n<(int)sizeof b){frame=b;Serial.println(frame);}
}
// Network handling runs on a separate task. Only the hardware loop owns alarm state.
WebServer web(80);
QueueHandle_t snapshots,commands;
struct Snapshot {char json[1200];uint32_t at;};
struct Command {char text[96];};
String challenges[4];
uint32_t issued[4];
String signText(const String &message){
 unsigned char out[32]; char hex[65];
 if(mbedtls_md_hmac(mbedtls_md_info_from_type(MBEDTLS_MD_SHA256),(const unsigned char*)IV_KEY,strlen(IV_KEY),(const unsigned char*)message.c_str(),message.length(),out)!=0)return "";
 for(int i=0;i<32;i++)snprintf(hex+2*i,3,"%02x",out[i]);
 return String(hex);
}
void challenge(){
 int s=web.arg("slot").toInt();
 if(s<0||s>3){web.send(400);return;}
 char token[25];snprintf(token,sizeof token,"%08x%08x%08x",esp_random(),esp_random(),esp_random());
 challenges[s]=token;issued[s]=millis();web.sendHeader("Cache-Control","no-store");web.send(200,"text/plain",token);
}
void handleRequest(int slot){
 String nonce=challenges[slot];challenges[slot]="";
 String payload=slot<2?"state":web.arg("plain");
 String digest=signText(nonce+":"+payload);
 if(!nonce.length()||millis()-issued[slot]>4000||digest.length()!=64||web.header("Authorization")!="HMAC "+digest){web.send(403);return;}
 String reply="OK";
 if(slot<2){
   Snapshot snap;
   if(!xQueuePeek(snapshots,&snap,0)||millis()-snap.at>350){web.send(503);return;}
   reply=snap.json;
 }else{
   Command cmd;
   if(payload.length()>=sizeof cmd.text || (slot==3?!payload.startsWith("sent:"):(payload!="sos"&&!payload.startsWith("ok:")))){web.send(400);return;}
   payload.toCharArray(cmd.text,sizeof cmd.text);
   if(!xQueueSend(commands,&cmd,0)){web.send(503);return;}
 }
 web.sendHeader("X-Auth",signText(nonce+":"+reply));web.send(200,"text/plain",reply);
}
void networkLoop(void*){
 WiFi.mode(WIFI_STA);WiFi.setAutoReconnect(true);WiFi.begin(IV_SSID,IV_PASS);
 const char *headers[]={"Authorization"};web.collectHeaders(headers,1);
 web.on("/challenge",HTTP_GET,challenge);
 web.on("/state",HTTP_GET,[]{handleRequest(web.arg("slot")=="1"?1:0);});
 web.on("/command",HTTP_POST,[]{handleRequest(2);});
 web.on("/ack",HTTP_POST,[]{handleRequest(3);});
 web.begin();
 for(;;){web.handleClient();vTaskDelay(pdMS_TO_TICKS(5));}
}
void setup(){
 Serial.setTxBufferSize(2048);Serial.begin(115200);
 pinMode(SOS_PIN,INPUT_PULLUP);pinMode(OK_PIN,INPUT_PULLUP);
 pinMode(LED_G,OUTPUT);pinMode(LED_Y,OUTPUT);pinMode(LED_R,OUTPUT);
 pinMode(BUZZ,OUTPUT);digitalWrite(BUZZ,!BUZZER_VIA_NPN);
 pinMode(TRIG_PIN,OUTPUT);digitalWrite(TRIG_PIN,LOW);
 pinMode(ECHO_PIN,INPUT);attachInterrupt(digitalPinToInterrupt(ECHO_PIN),echoEdge,CHANGE);
 Wire.begin(21,22);Wire.setTimeOut(15);imuOK=initIMU();
 char id[24];snprintf(id,sizeof id,"IV-%012llX",(unsigned long long)ESP.getEfuseMac());
 unitID=id;bootID=String(esp_random(),HEX);
 if(strlen(IV_SSID)&&strlen(IV_KEY)>=24){
   snapshots=xQueueCreate(1,sizeof(Snapshot));commands=xQueueCreate(4,sizeof(Command));
   if(snapshots&&commands)xTaskCreatePinnedToCore(networkLoop,"network",12288,NULL,1,NULL,0);
 }
}
void loop(){
 uint32_t t=millis();
 bool urgent=sos.pressed(t),fine=okKey.pressed(t);
 if(urgent)alarmBox.begin(t,"button",true);
 else if(fine && digitalRead(SOS_PIN)==HIGH)alarmBox.ok(t);
 if(commands){
   Command cmd;
   if(xQueueReceive(commands,&cmd,0)){
    String s=cmd.text;
    if(s=="sos")alarmBox.begin(t,"phone",true);
    else if(s=="ok:"+incident() && !urgent && incident().length())alarmBox.ok(t);
    else if(s=="sent:"+incident())alarmBox.sent(t);
   }
 }
 while(Serial.available()){
   char c=Serial.read();
   if(c=='\n'){if(line=="sent:"+incident())alarmBox.sent(t);line="";}
   else if(c!='\r'&&line.length()<96)line+=c;
 }
 if(t-lastIMU>=10){lastIMU=t;sampleIMU(t);}
 if(t-lastHz>=1000){hz=samples;samples=0;lastHz=t;peak=0;}
 ranging(t);alarmBox.tick(t);
 Alarm::Lights out=alarmBox.outputs(t,zone);
 digitalWrite(LED_G,out.green);digitalWrite(LED_Y,out.yellow);digitalWrite(LED_R,out.red);
 digitalWrite(BUZZ,BUZZER_VIA_NPN?out.buzz:!out.buzz);
 if(t-lastFrame>=100){
   lastFrame=t;makeFrame(t,out.green,out.yellow,out.red,out.buzz);
   if(snapshots){
     Snapshot snap;frame.toCharArray(snap.json,sizeof snap.json);snap.at=t;xQueueOverwrite(snapshots,&snap);
     if(!WiFi.localIP().toString().equals("0.0.0.0") && seq%50==1)Serial.println("# WiFi "+WiFi.localIP().toString());
   }
 }
 delay(1);
}
