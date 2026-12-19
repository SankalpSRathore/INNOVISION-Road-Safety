package iv.connect

import android.Manifest.permission.*
import android.app.*
import android.content.*
import android.content.pm.PackageManager
import android.location.*
import android.net.Uri
import android.os.*
import android.widget.*
import android.hardware.Camera
import android.view.SurfaceHolder
import android.view.SurfaceView
import com.google.zxing.*
import com.google.zxing.common.HybridBinarizer
import com.google.zxing.qrcode.QRCodeReader
import org.json.JSONObject
import java.net.*
import java.security.MessageDigest
import java.security.cert.X509Certificate
import java.util.concurrent.*
import javax.net.ssl.*
import kotlin.concurrent.thread

private fun Context.prefs() = getSharedPreferences("vehicle", Context.MODE_PRIVATE)
private fun SharedPreferences.value(key:String) = getString(key,"").orEmpty()
private fun request(ip:String, endpoint:String, pin:String="", token:String="", body:String?=null,nonce:String=""):String {
    require(ip.matches(Regex("""(?:\d{1,3}\.){3}\d{1,3}""")))
    val url = if(pin.isEmpty()) "http://$ip$endpoint" else "https://$ip:8443$endpoint"
    val conn = URL(url).openConnection() as HttpURLConnection
    try {
        if(conn is HttpsURLConnection){
            val trust=object:X509TrustManager {
                override fun getAcceptedIssuers()=emptyArray<X509Certificate>()
                override fun checkClientTrusted(chain:Array<X509Certificate>, authType:String)=error("Client")
                override fun checkServerTrusted(chain:Array<X509Certificate>, authType:String){
                    val cert=chain.first()
                    cert.checkValidity()
                    val actual=MessageDigest.getInstance("SHA-256").digest(cert.encoded).joinToString(""){"%02x".format(it)}
                    if(actual!=pin)throw java.security.cert.CertificateException("Fingerprint mismatch")
                }
            }
            val tls=SSLContext.getInstance("TLS")
            tls.init(null,arrayOf<TrustManager>(trust),null)
            conn.sslSocketFactory=tls.socketFactory
            conn.hostnameVerifier=HostnameVerifier { host,_ -> host==ip }
        }
        conn.instanceFollowRedirects=false
        conn.connectTimeout=if(endpoint=="/hello")2200 else 4000
        conn.readTimeout=4000
        fun sign(value:String):String{
            val mac=javax.crypto.Mac.getInstance("HmacSHA256")
            mac.init(javax.crypto.spec.SecretKeySpec(token.toByteArray(),"HmacSHA256"))
            return mac.doFinal((nonce+":"+value).toByteArray()).joinToString(""){"%02x".format(it)}
        }
        if(nonce.isNotEmpty())conn.setRequestProperty("Authorization","HMAC "+sign(body?:"state"))
        else if(token.isNotEmpty()) conn.setRequestProperty("Authorization","Bearer $token")
        if(body!=null){
            conn.doOutput=true
            conn.setRequestProperty("Content-Type",if(pin.isEmpty()) "text/plain" else "application/json")
            conn.outputStream.use{it.write(body.toByteArray())}
        }
        if(conn.responseCode==401) throw SecurityException("Revoked")
        when(conn.responseCode){
            403->error("Incorrect code. Scan a fresh QR.")
            410->error("QR expired or already used. Generate a new QR.")
            429->error("Too many attempts. Wait a minute, then rescan.")
            400->error("Check automatic date and time on phone and laptop.")
            404->error("Upgrade the laptop to INNOVISION 2.")
        }
        check(conn.responseCode in 200..299){"Laptop returned HTTP "+conn.responseCode}
        val answer=conn.inputStream.bufferedReader().use{it.readText()}
        if(nonce.isNotEmpty())require(sign(answer).equals(conn.getHeaderField("X-Auth"),true))
        return answer
    } finally {conn.disconnect()}
}
private fun SharedPreferences.box(command:String?=null):String{
    val slot=if(command==null)1 else 2
    val ip=value("box")
    val challenge=request(ip,"/challenge?slot=$slot")
    require(challenge.matches(Regex("[a-fA-F0-9]{3,24}")))
    return request(ip,if(command==null)"/state?slot=1" else "/command",token=value("secret"),body=command,nonce=challenge)
}

private fun problem(e:Exception):String {
    val reasons=generateSequence<Throwable>(e){it.cause}.map{it.toString()}.joinToString()
    return when {
        reasons.contains("Fingerprint mismatch")->"Different laptop certificate. Generate a new QR on your laptop."
        reasons.contains("CertificateExpired") || reasons.contains("CertificateNotYetValid")->"Certificate date error. Check automatic time on both devices and restart laptop service."
        e is SSLException -> "Secure link failed. Check both clocks and rescan a fresh QR."
        e is SecurityException -> "Pairing revoked. Scan a new code."
        e is SocketTimeoutException || e is ConnectException || e is NoRouteToHostException -> "Laptop unreachable. Join the same private Wi-Fi, allow TCP 8443 on Windows and disable guest isolation."
        e is IllegalStateException -> e.message ?: "Refresh QR and retry"
        else -> "Check QR or address · "+e.javaClass.simpleName
    }
}
private fun SharedPreferences.send(endpoint:String,body:JSONObject):JSONObject{
    require(value("pin").length==64 && value("token").isNotEmpty())
    return JSONObject(request(value("ip"),endpoint,value("pin"),value("token"),body.toString()))
}
private fun fix(p:SharedPreferences):JSONObject? {
    val g=runCatching{JSONObject(p.value("gps"))}.getOrNull()?:return null
    if(System.currentTimeMillis()-g.optLong("time") !in -2000L..4999L)return null
    if(SystemClock.elapsedRealtime()-g.optLong("ticks",-10000) !in 0L..4999L)return null
    return g
}
class Main:Activity(){
    private val ui=Handler(Looper.getMainLooper())
    private val teal=0xff006e67.toInt()
    private val red=0xffb62433.toInt()
    private val ink=0xff172e43.toInt()
    private val paper=0xffeff4f8.toInt()
    private lateinit var range:TextView
    private lateinit var status:TextView
    private lateinit var speed:TextView
    private lateinit var info:TextView
    private lateinit var nearby:LinearLayout
    private lateinit var emergency:TextView
    private lateinit var panel:LinearLayout
    private lateinit var holder:LinearLayout
    private var lastList=""
    private var pairing=false
    private var pendingStart=false
    private fun dp(n:Int)=(resources.displayMetrics.density*n).toInt()
    private fun shape(color:Int)=android.graphics.drawable.GradientDrawable().apply{setColor(color);cornerRadius=dp(16).toFloat()}
    private fun card(parent:LinearLayout=panel)=LinearLayout(this).apply{
        orientation=LinearLayout.VERTICAL;setPadding(dp(16),dp(12),dp(16),dp(14))
        background=shape(-1);parent.addView(this,LinearLayout.LayoutParams(-1,-2).apply{bottomMargin=dp(12)})
    }
    private fun label(title:String,size:Int=15,c:Int=ink,parent:LinearLayout=holder)=TextView(this).apply{
        text=title;textSize=size.toFloat();setTextColor(c);setPadding(0,dp(4),0,dp(4))
        if(size>=18)setTypeface(null,1)
        parent.addView(this)
    }
    private fun action(title:String,c:Int=teal,parent:LinearLayout=holder,fn:()->Unit)=Button(this).apply{
        text=title;isAllCaps=false;setTextColor(-1);background=shape(c)
        parent.addView(this,LinearLayout.LayoutParams(-1,dp(48)).apply{topMargin=dp(7)})
        setOnClickListener{fn()}
    }
    private fun field(title:String)=EditText(this).apply{hint=title;textSize=15f;isSingleLine=true;holder.addView(this)}
    private fun open(intent:Intent){try{startActivity(intent)}catch(e:Exception){note("No compatible app installed")}}
    private fun dial(n:String)=open(Intent(Intent.ACTION_DIAL,Uri.fromParts("tel",n,null)))
    private fun note(s:String)=runOnUiThread{Toast.makeText(this,s,Toast.LENGTH_LONG).show()}
    private fun summary():String{
        val g=fix(prefs()) ?: return "No fresh GPS fix"
        return "Location ±"+g.optInt("accuracy")+" m · "+java.util.Date(g.getLong("time"))+"\nhttps://maps.google.com/?q="+g.get("lat")+","+g.get("lon")
    }
    private fun showHelp(p:SharedPreferences,live:Boolean){
        val all=if(live)runCatching{JSONObject(p.value("places"))}.getOrNull() else null
        val key=all?.let{it.optString("time")+it.optString("status")+ (SystemClock.elapsedRealtime()/10000)}?:"-"
        if(lastList==key)return
        lastList=key
        nearby.removeAllViews()
        if(all==null){label("Waiting for live GPS and laptop link",15,ink,nearby);return}
        label(all.optString("status")+" · © OpenStreetMap contributors"+(if(all.optLong("time")>0)" · "+android.text.format.DateFormat.format("HH:mm",all.optLong("time")) else ""),13,teal,nearby)
        val list=all.optJSONArray("places")?:return
        for(kind in listOf("Hospital","Ambulance","Police","Fire","Mechanic")){
            val matches=(0 until list.length()).map{list.getJSONObject(it)}.filter{it.getString("kind")==kind}
            label(kind+"  ·  "+matches.size,18,ink,nearby)
            for(item in matches.take(2)){
                label(item.getString("name")+"  ·  "+item.getInt("metres")+" m away\n"+item.optString("address"),15,ink,nearby)
                val phone=item.optString("phone")
                if(phone.isNotEmpty())action("Call "+phone,teal,nearby){dial(phone)}
                val dest=item.get("lat").toString()+","+item.get("lon")
                action("Directions",ink,nearby){open(Intent(Intent.ACTION_VIEW,Uri.parse("https://www.google.com/maps/dir/?api=1&destination="+dest)))}
            }
        }
    }
    private val refresh=object:Runnable{
        override fun run(){
            val p=prefs()
            val live=p.value("token").isNotEmpty()&&SystemClock.elapsedRealtime()-p.getLong("seen",-9000) in 0L..5499L
            val g=fix(p)
            val valid=g!=null && g.has("speed") && g.optDouble("accuracy")<=40 && g.optDouble("speedAccuracy",0.0)<=3 && g.optDouble("speed") in 0.0..500.0
            speed.text=(if(valid) "%.0f".format(g!!.getDouble("speed")) else "—")+" km/h"
            status.text=when{
                pairing->"Checking laptop connection…"
                p.value("token").isEmpty()->p.value("error").ifEmpty{"Scan the QR in Connect on your laptop"}
                live->"Online  •  "+p.value("ip")+"  •  Phone GPS"
                else->"Saved  •  "+p.value("ip")+"\n"+p.value("server")
            }
            info.text=(if(g==null) "Waiting for precise location" else if(!valid) "Speed unavailable · GPS ±"+g.optInt("accuracy")+" m" else "GPS ±"+g.optInt("accuracy")+" m"+if(g.has("speedAccuracy")) " · speed ±%.1f km/h".format(g.getDouble("speedAccuracy")*3.6) else " · speed accuracy unknown")+
                "\n"+(if(System.currentTimeMillis()-p.getLong("last",0) in 0L..3000L)p.value("state") else "No direct Wi-Fi box link")
            range.text=if(live&&SystemClock.elapsedRealtime()<p.getLong("probeUntil",0L))p.value("range").ifBlank{"No current probe reading"} else "Probe unavailable"
            emergency.text=if(live)p.value("dispatch") else "Laptop offline · Call 112 for help"
            showHelp(p,live&&g!=null)
            ui.postDelayed(this,300)
        }
    }
    private fun startTrip(){
        if(prefs().value("token").isEmpty()){note("Pair with the laptop first");return}
        if(checkSelfPermission(ACCESS_FINE_LOCATION)!=PackageManager.PERMISSION_GRANTED){
            requestPermissions(arrayOf(ACCESS_FINE_LOCATION,ACCESS_COARSE_LOCATION),1);return
        }
        try{
            startForegroundService(Intent(this,Trip::class.java))
            if(Build.VERSION.SDK_INT>=33&&checkSelfPermission(POST_NOTIFICATIONS)!=PackageManager.PERMISSION_GRANTED)
                requestPermissions(arrayOf(POST_NOTIFICATIONS),3)
            if(!getSystemService(LocationManager::class.java).isProviderEnabled("gps"))note("Turn on phone location for speed")
        }catch(e:Exception){note("Keep app open and tap Resume sharing")}
    }
    override fun onRequestPermissionsResult(code:Int,permissions:Array<out String>,results:IntArray){
        super.onRequestPermissionsResult(code,permissions,results)
        if(code==2 && checkSelfPermission(CAMERA)==0)scan()
        else if(code==1 && checkSelfPermission(ACCESS_FINE_LOCATION)==0) startTrip()
        else if(code==1)note("Paired. Allow precise location in app settings, then resume sharing.")
        else if(code==2)note("Camera denied. Use manual pairing below.")
    }
    private fun pair(data:JSONObject){
        if(pairing)return
        val ip=data.optString("ip")
        val pin=data.optString("pin").lowercase()
        val code=data.optString("code")
        if(!pin.matches(Regex("[a-f0-9]{64}"))||ip.isBlank()||!code.matches(Regex("[a-fA-F0-9]{32}"))){note("Use a new INNOVISION 2 QR or check all manual fields");return}
        val ips=data.optJSONArray("ips")
        val candidates=(listOf(ip)+(0 until minOf(8,ips?.length()?:0)).map{ips!!.optString(it)}).distinct()
        AlertDialog.Builder(this).setTitle("Pair & share location?").setMessage("Compare laptop fingerprint\n"+pin.chunked(8).joinToString(" ")+"\n\nShare GPS and speed with your laptop. Online maps, weather and service providers receive location queries. End sharing anytime.")
        .setNegativeButton("Cancel",null).setPositiveButton("Pair & share"){_,_->
            pairing=true
            stopService(Intent(this,Trip::class.java))
            thread{
                try{
                    var selected:String?=null
                    var failure:Exception?=null
                    for(host in candidates){
                        try{
                            if(JSONObject(request(host,"/hello",pin)).optString("app")=="INNOVISION"){selected=host;break}
                        }catch(e:Exception){if(failure !is SSLException)failure=e}
                    }
                    val laptop=selected?:throw failure?:IllegalStateException("No laptop found")
                    val reply=JSONObject(request(laptop,"/pair",pin,body=JSONObject().put("code",code).toString()))
                    val box=reply.optJSONObject("device")
                    prefs().edit().putString("ip",laptop).putString("pin",pin).putString("token",reply.getString("token"))
                        .putString("box",box?.getString("ip")).putString("secret",box?.getString("secret")).remove("error").remove("gps").remove("places").remove("seen").putString("server","Waiting for GPS permission").apply()
                    runOnUiThread{pairing=false;if(hasWindowFocus())startTrip() else {pendingStart=true;ui.postDelayed({if(pendingStart&&hasWindowFocus()){pendingStart=false;startTrip()}},300)}}
                }catch(e:Exception){
                    val error=problem(e)
                    prefs().edit().putString("error",error).apply()
                    runOnUiThread{pairing=false;if(!isFinishing&&!isDestroyed)AlertDialog.Builder(this).setTitle("Could not pair").setMessage(error+"\n"+candidates.joinToString()).setPositiveButton("OK",null).show()}
                }
            }
        }.show()
    }
    override fun onWindowFocusChanged(focus:Boolean){
        super.onWindowFocusChanged(focus)
        if(focus&&pendingStart){pendingStart=false;startTrip()}
    }
    private fun sos(){
        val p=prefs()
        AlertDialog.Builder(this).setTitle("Send SOS?").setMessage("Use the linked box or laptop to record this incident. Automatic delivery requires a configured provider. Call 112 for immediate help.")
        .setNegativeButton("Cancel",null).setPositiveButton("Send SOS"){_,_->thread{
            try{
                if(p.value("box").isNotEmpty()){p.box("sos");note("Box received SOS. Check provider status and call 112.")}
                else {
                    val id="mobile-"+java.util.UUID.randomUUID()
                    val result=p.send("/sos",JSONObject().put("id",id))
                    note(result.getString("status"))
                }
            }catch(e:Exception){note("SOS unconfirmed. Call 112 now.")}
        }}.show()
    }
    override fun onCreate(savedInstanceState:Bundle?){
        super.onCreate(savedInstanceState)
        panel=LinearLayout(this).apply{orientation=LinearLayout.VERTICAL;setPadding(dp(16),dp(20),dp(16),dp(26))}
        val frame=LinearLayout(this).apply{orientation=LinearLayout.VERTICAL;setBackgroundColor(paper);fitsSystemWindows=true}
        val scroll=ScrollView(this).apply{addView(panel)}
        frame.addView(scroll,LinearLayout.LayoutParams(-1,0,1f))
        val tabs=LinearLayout(this).apply{orientation=LinearLayout.HORIZONTAL;setPadding(dp(8),0,dp(8),dp(10));setBackgroundColor(-1)}
        frame.addView(tabs)
        setContentView(frame)
        fun tab(title:String,c:Int,fn:()->Unit){
            action(title,c,tabs,fn).layoutParams=LinearLayout.LayoutParams(0,dp(48),1f).apply{setMargins(dp(3),dp(8),dp(3),0)}
        }
        tab("Drive",ink){scroll.smoothScrollTo(0,0)}
        tab("Nearby",teal){scroll.smoothScrollTo(0,(nearby.parent as android.view.View).top)}
        tab("SOS",red){scroll.smoothScrollTo(0,(emergency.parent as android.view.View).top)}
        tab("112",red){dial("112")}
        holder=card()
        holder.addView(ImageView(this).apply{setImageResource(resources.getIdentifier("team","drawable",packageName))},LinearLayout.LayoutParams(-1,dp(62)))
        label("INNOVISION  /  CONNECT",16,teal).gravity=17
        speed=label("— km/h",42);speed.gravity=17
        status=label("",15,teal)
        info=label("",14)
        range=label("",16,teal)
        action("Scan laptop QR"){if(checkSelfPermission(CAMERA)!=0)requestPermissions(arrayOf(CAMERA),2)else scan()}
        action("Resume sharing",ink){startTrip()}
        action("Stop sharing",ink){
            val p=prefs()
            stopService(Intent(this,Trip::class.java))
            thread{runCatching{p.send("/stop",JSONObject())}}
        }
        holder=card()
        label("Emergency",21)
        emergency=label("",14,red)
        action("Call 112  ·  India",red){dial("112")}
        action("Send SOS  ·  Confirm request",red){sos()}
        action("I’m OK  ·  Tell box",ink){thread{
            try{prefs().box("ok:"+prefs().value("incident"));note("Box received update. Contact responders separately.")}
            catch(e:Exception){note("Use the physical button. Contact responders separately.")}
        }}
        val contact=field("Trusted contact number")
        contact.setText(prefs().value("contact"))
        action("Save contact"){prefs().edit().putString("contact",contact.text.toString()).apply();note("Saved locally")}
        action("Call contact"){dial(contact.text.toString())}
        action("Share location by SMS"){open(Intent(Intent.ACTION_SENDTO,Uri.fromParts("smsto",contact.text.toString(),null)).putExtra("sms_body","INNOVISION "+summary()))}
        holder=card()
        label("Nearby help",21)
        label("Straight-line distance · Listings do not confirm availability.",14)
        nearby=LinearLayout(this).apply{orientation=LinearLayout.VERTICAL};holder.addView(nearby)
        holder=card()
        label("Manual connection",20)
        val address=field("Laptop IPv4")
        val pin=field("Certificate fingerprint")
        val code=field("Pairing code")
        action("Pair manually"){pair(JSONObject().put("ip",address.text.toString().trim()).put("pin",pin.text.toString().replace(" ","").trim()).put("code",code.text.toString().trim()))}
        action("Forget laptop & clear local data",ink){stopService(Intent(this,Trip::class.java));prefs().edit().clear().apply();contact.setText("");note("Use Remove phone on laptop to revoke access.")}
    }
    @Suppress("DEPRECATION")
    private fun scan(){
        val preview=SurfaceView(this)
        val dialog=Dialog(this)
        dialog.setContentView(preview)
        var cam:Camera?=null
        var last=0L
        preview.holder.addCallback(object:SurfaceHolder.Callback{
            override fun surfaceCreated(holder:SurfaceHolder){
                try{
                    val camera=Camera.open()
                    cam=camera
                    val params=camera.parameters
                    if(params.supportedFocusModes?.contains("continuous-picture")==true){
                        params.focusMode="continuous-picture"
                        camera.parameters=params
                    }
                    camera.setDisplayOrientation(90)
                    camera.setPreviewDisplay(holder)
                    val size=camera.parameters.previewSize
                    camera.setPreviewCallback { bytes,_ ->
                        val now=SystemClock.elapsedRealtime()
                        if(now-last>250 && dialog.isShowing){
                            last=now
                            val value=runCatching {
                                val source=PlanarYUVLuminanceSource(bytes,size.width,size.height,0,0,size.width,size.height,false)
                                JSONObject(QRCodeReader().decode(BinaryBitmap(HybridBinarizer(source))).text)
                            }.getOrNull()
                            if(value!=null){dialog.dismiss();pair(value)}
                        }
                    }
                    camera.startPreview()
                }catch(e:Exception){dialog.dismiss();note("Use manual pairing")}
            }
            override fun surfaceChanged(holder:SurfaceHolder,format:Int,w:Int,h:Int){}
            override fun surfaceDestroyed(holder:SurfaceHolder){cam?.release();cam=null}
        })
        dialog.show()
        dialog.window?.setLayout(-1,-1)
    }
    override fun onResume(){super.onResume();refresh.run()}
    override fun onPause(){ui.removeCallbacks(refresh);super.onPause()}
}

class Trip:Service(),LocationListener{
    private val worker=Executors.newScheduledThreadPool(2)
    private lateinit var gps:LocationManager
    @Volatile private var latest:JSONObject?=null
    @Volatile private var hardware:JSONObject?=null
    @Volatile private var seen=0L
    private var notified=""
    override fun onBind(intent:Intent?)=null
    override fun onLocationChanged(l:Location){
        val age=(SystemClock.elapsedRealtimeNanos()-l.elapsedRealtimeNanos)/1000000
        if(age !in 0L..4999L || !l.hasAccuracy())return
        val g=JSONObject().put("ticks",l.elapsedRealtimeNanos/1000000).put("time",l.time).put("lat",l.latitude).put("lon",l.longitude).put("accuracy",l.accuracy.toDouble())
        if(l.hasSpeed()&&l.speed.isFinite())g.put("speed",l.speed*3.6)
        if(l.hasSpeedAccuracy()&&l.speedAccuracyMetersPerSecond.isFinite())g.put("speedAccuracy",l.speedAccuracyMetersPerSecond.toDouble())
        if(l.hasBearing())g.put("heading",l.bearing.toDouble())
        if(l.hasAltitude())g.put("altitude",l.altitude)
        latest=g
        prefs().edit().putString("gps",g.toString()).apply()
    }
    override fun onStatusChanged(provider:String?,status:Int,extras:Bundle?){}
    override fun onProviderEnabled(provider:String){}
    override fun onProviderDisabled(provider:String){}
    private fun notification(channel:String,title:String)=Notification.Builder(this,channel)
        .setSmallIcon(android.R.drawable.ic_dialog_info).setContentTitle(title)
        .setContentText("Open location and contact controls")
        .setContentIntent(PendingIntent.getActivity(this,0,Intent(this,Main::class.java),PendingIntent.FLAG_IMMUTABLE)).build()
    override fun onCreate(){
        super.onCreate()
        val manager=getSystemService(NotificationManager::class.java)
        for(channel in listOf("trip","SOS"))manager.createNotificationChannel(NotificationChannel(channel,channel,if(channel=="SOS")4 else 2))
        startForeground(1,notification("trip","INNOVISION • trip active"))
        gps=getSystemService(LocationManager::class.java)
        if(checkSelfPermission(ACCESS_FINE_LOCATION)==PackageManager.PERMISSION_GRANTED)
            runCatching{gps.requestLocationUpdates(LocationManager.GPS_PROVIDER,1000,0f,this)}
        val p=prefs()
        worker.scheduleWithFixedDelay({
            try{
                if(p.value("box").isEmpty())return@scheduleWithFixedDelay
                val j=JSONObject(p.box())
                require(j.getString("product")=="INNOVISION")
                hardware=j;seen=System.currentTimeMillis()
                val state=j.getString("stage")
                val id=j.optString("incident")
                p.edit().putLong("last",seen).putString("state",j.getString("deviceId")+" • "+state).putString("incident",id).apply()
                if(state in listOf("countdown","queued")&&notified!=id+state){
                    manager.notify(2,notification("SOS","SOS • $state • tap for help"))
                    notified=id+state
                }else if(state!="countdown"&&state!="queued") manager.cancel(2)
            }catch(e:Exception){hardware=null}
        },0,400,TimeUnit.MILLISECONDS)
        worker.scheduleWithFixedDelay({
            try{
                val linked=hardware!=null&&System.currentTimeMillis()-seen<3000
                val body=JSONObject().put("model",Build.MODEL).put("trip",true).put("gps",fix(p))
                    .put("contact",p.value("contact").isNotBlank()).put("permission",checkSelfPermission(ACCESS_FINE_LOCATION)==0)
                    .put("battery",getSystemService(BatteryManager::class.java).getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY))
                    .put("connected",linked)
                if(linked)body.put("incident",hardware)
                if(p.value("token").isEmpty())return@scheduleWithFixedDelay
                val token=p.value("token")
                val sentAt=SystemClock.elapsedRealtime()
                val response=p.send("/phone",body)
                if(worker.isShutdown||token!=p.value("token"))return@scheduleWithFixedDelay
                val incident=response.optJSONObject("ambulance")
                val delivery=if(!response.optBoolean("dispatch"))"Automatic dispatch unavailable · Call 112" else if(incident==null)"Provider configured · no receipt yet" else "Last SOS "+java.util.Date(incident.optLong("updated"))+" · "+incident.optString("status")
                val link=response.optJSONObject("probe")
                val reading=if(link==null)"" else link.optString("sector")+" probe · %.2f m".format(link.getDouble("distanceM"))+
                    (if(link.has("buzzer"))" · buzzer "+(if(link.getBoolean("buzzer"))"on" else "off") else "")
                p.edit().putLong("probeUntil",sentAt+(link?.optLong("remainingMs")?:0)).putString("range",reading).putString("server","Laptop online").putLong("seen",SystemClock.elapsedRealtime()).putString("places",response.optJSONObject("nearby")?.toString()).putString("dispatch",delivery).apply()
            }catch(e:SecurityException){if(worker.isShutdown)return@scheduleWithFixedDelay;p.edit().remove("token").remove("secret").putString("server","Pair again").apply();stopSelf()}
            catch(e:Exception){p.edit().putString("server",problem(e)+" · retrying").apply()}
        },0,550,TimeUnit.MILLISECONDS)
    }
    override fun onDestroy(){
        worker.shutdownNow()
        gps.removeUpdates(this)
        prefs().edit().remove("gps").remove("seen").remove("places").putLong("last",0).putString("server","Trip stopped").apply()
        super.onDestroy()
    }
}
