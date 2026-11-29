string SERVER = "https://SEU-SERVICO.onrender.com";
string SECRET = "COLOQUE_SYSTEM_SECRET";
integer channel;
integer listener;
integer step;
string avatar;
key pending;
key health;
integer deadline;
string action;
menu(){step=0;llDialog(llGetOwner(),"Virtual Life SL",["Cadastrar","Login","Logout","Reiniciar","Teleportar","Definir local","Status","Excluir conta","Fechar"],channel);}
send(string act,string name,string password){if(pending!=NULL_KEY){llOwnerSay("Aguarde a resposta anterior.");return;}vector p=llGetPos();action=act;pending=llHTTPRequest(SERVER+"/api/control",[HTTP_METHOD,"POST",HTTP_MIMETYPE,"application/json",HTTP_CUSTOM_HEADER,"X-System-Key",SECRET],llList2Json(JSON_OBJECT,["action",act,"owner",(string)llGetOwner(),"name",name,"password",password,"region",llGetRegionName(),"x",p.x,"y",p.y,"z",p.z]));if(pending==NULL_KEY)llOwnerSay("Falha ao enviar.");}
default{
state_entry(){llSetText("VIRTUAL LIFE SL\nVerificando servidor",<1,1,0>,1);llSetTimerEvent(60);health=llHTTPRequest(SERVER+"/health",[HTTP_METHOD,"GET"],"");}
on_rez(integer p){llResetScript();}
changed(integer c){if(c & (CHANGED_OWNER|CHANGED_REGION))llResetScript();}
touch_start(integer n){if(llDetectedKey(0)!=llGetOwner())return;if(listener)llListenRemove(listener);channel=-100000-(integer)llFrand(1000000000);listener=llListen(channel,"",llGetOwner(),"");deadline=llGetUnixTime()+120;menu();}
listen(integer ch,string nm,key id,string msg){deadline=llGetUnixTime()+120;if(step==1){avatar=msg;step=2;llTextBox(id,"Digite a senha. ATENCAO: canal LSL nao garante sigilo.",channel);return;}if(step==2){step=0;send("add",avatar,msg);avatar="";llListenRemove(listener);listener=0;return;}if(msg=="Cadastrar"){step=1;llTextBox(id,"Nome de login do avatar:",channel);}else if(msg=="Login")send("start","","");else if(msg=="Logout")send("stop","","");else if(msg=="Reiniciar")send("restart","","");else if(msg=="Teleportar")send("teleport","","");else if(msg=="Excluir conta")llDialog(id,"Excluir a conta cadastrada?",["Confirmar exclusao","Fechar"],channel);else if(msg=="Confirmar exclusao")send("delete","","");else if(msg=="Definir local")send("location","","");else if(msg=="Status")send("status","","");else if(msg=="Fechar"){llListenRemove(listener);listener=0;}}
timer(){if(listener && llGetUnixTime()>deadline){llListenRemove(listener);listener=0;step=0;avatar="";}if(health==NULL_KEY)health=llHTTPRequest(SERVER+"/health",[HTTP_METHOD,"GET"],"");}
http_response(key req,integer code,list meta,string body){if(req==health){health=NULL_KEY;if(code==200){llSetText("VIRTUAL LIFE SL\nServidor ONLINE",<0,1,0>,1);if(pending==NULL_KEY)send("status","","");}else llSetText("VIRTUAL LIFE SL\nServidor indisponivel",<1,0,0>,1);return;}if(req==pending){pending=NULL_KEY;if(code>=200 && code<300){if(action=="status")llSetText("VIRTUAL LIFE SL\nServidor ONLINE\nBot: "+llJsonGetValue(body,["online"])+"/"+llJsonGetValue(body,["total"]),<0,1,0>,1);else llOwnerSay("Comando recebido: "+action);}else llOwnerSay("Falha HTTP "+(string)code);}}
}
