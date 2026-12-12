
const $ = id => document.getElementById(id);
let game = "durak", room = null, client = null, channel = null, busy = false;
let selectedDurakCards = new Set();
const PROFILE_KEY="cardhub-profile-v1";
function loadProfile(){try{return {...{name:"",avatar:"",wins:0,losses:0,draws:0,processed:[]},...JSON.parse(localStorage.getItem(PROFILE_KEY)||"{}")}}catch{return {name:"",avatar:"",wins:0,losses:0,draws:0,processed:[]}}}
let profile=loadProfile();
function saveProfileData(){localStorage.setItem(PROFILE_KEY,JSON.stringify(profile));syncProfileUI()}
function profilePayload(){return {name:profile.name||name(),avatar:typeof profile.avatar==="string"&&profile.avatar.startsWith("data:image/")?profile.avatar:"",wins:profile.wins||0,losses:profile.losses||0,draws:profile.draws||0}}
function avatarHTML(p){const src=typeof p?.avatar==="string"&&p.avatar.startsWith("data:image/")?p.avatar:"";return src?`<img src="${safe(src)}" alt="">`:safe((p?.name||"И").slice(0,1).toUpperCase())}
function syncProfileUI(){if($("name"))$("name").value=profile.name||$("name").value||"";if($("profileName"))$("profileName").value=profile.name||"";if($("navAvatar"))$("navAvatar").innerHTML=profile.avatar?`<img src="${profile.avatar}" alt="">`:"＋";if($("profileAvatar")){$("profileAvatar").src=profile.avatar||"";$ ("profileAvatar").style.display=profile.avatar?"block":"none"}if($("statWins")){$("statWins").textContent=profile.wins;$ ("statLosses").textContent=profile.losses;$ ("statDraws").textContent=profile.draws;const total=profile.wins+profile.losses+profile.draws;$ ("statTotal").textContent=total;$ ("statRate").textContent=(total?Math.round(profile.wins/total*100):0)+"%"}}
function openOwnProfile(){syncProfileUI();$("profileModal").classList.remove("hidden")}
function closeOwnProfile(){$("profileModal").classList.add("hidden")}
function outcomeFor(s,uid){if(s.game==="durak"){if(s.winnerId)return s.winnerId===uid?"wins":"losses";if(s.winner==="Ничья")return "draws";const winner=s.players.find(x=>x.name===s.winner);return winner?(winner.id===uid?"wins":"losses"):"draws"}if(s.game==="uno"){return s.winnerId?(s.winnerId===uid?"wins":"losses"):"draws"}if(s.game==="twentyone"){const result=s.results?.find(x=>x.id===uid);return result?.result==="Победа"?"wins":result?.result==="Ничья"?"draws":result?"losses":"draws"}return "draws"}
function recordFinishedGame(s){if(!s?.done||!s.gameId||profile.processed.includes(s.gameId))return;const result=outcomeFor(s,room.me);profile[result]=(profile[result]||0)+1;profile.processed.push(s.gameId);if(profile.processed.length>100)profile.processed=profile.processed.slice(-100);saveProfileData();const data=profilePayload(),local=s.players.find(x=>x.id===room.me);if(local)Object.assign(local,data);const roomPlayer=room.players.find(x=>x.id===room.me);if(roomPlayer)Object.assign(roomPlayer,data);if(isHost())persist();else sendRoomMessage({type:"profile",player:{id:room.me,...data},sender:room.me}).catch(()=>{})}
function playerStatsMarkup(p){const w=Number(p?.wins)||0,l=Number(p?.losses)||0,d=Number(p?.draws)||0;return `<small class="seat-record">${w} побед · ${l} пораж. · ${d} ничьих</small>`}
function openPlayerProfile(id){const s=room?.state;const p=s?.players.find(x=>x.id===id)||room?.players.find(x=>x.id===id);if(!p)return;const w=Number(p.wins)||0,l=Number(p.losses)||0,d=Number(p.draws)||0,total=w+l+d;$("playerProfileTitle").textContent=p.name||"Игрок";$("opponentAvatar").src=typeof p.avatar==="string"&&p.avatar.startsWith("data:image/")?p.avatar:"";$("opponentAvatar").style.display=p.avatar?"block":"none";$("opWins").textContent=w;$("opLosses").textContent=l;$("opDraws").textContent=d;$("opTotal").textContent=total;$("opRate").textContent=(total?Math.round(w/total*100):0)+"%";$("playerProfileModal").classList.remove("hidden")}

const SUITS = ["♠","♥","♦","♣"], RANKS = ["6","7","8","9","10","В","Д","К","Т"];
const UNO_COLORS = ["red","yellow","green","blue"];
const safe = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
function toast(t){$("toast").textContent=t;$("toast").classList.add("show");setTimeout(()=>$("toast").classList.remove("show"),2600)}
function show(id){["home","lobby","game"].forEach(x=>$(x).classList.toggle("hidden",x!==id))}
function me(){return room?.players.find(p=>p.id===room.me)}
function isHost(){return room?.host===room?.me}
function name(){return $("name").value.trim().slice(0,18)||"Игрок"}
function shuffle(a){for(let i=a.length-1;i>0;i--){let j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]]}return a}
function deck36(){return shuffle(SUITS.flatMap(s=>RANKS.map((r,i)=>({s,r,v:i+6}))))}
function deck52(){return shuffle(SUITS.flatMap(s=>["2","3","4","5","6","7","8","9","10","В","Д","К","Т"].map(r=>({s,r,v:r==="Т"?11:["В","Д","К"].includes(r)?10:Number(r)}))))}
function unoDeck(){let d=[];for(let c of UNO_COLORS){d.push({c,v:"0"});for(let n=1;n<=9;n++)for(let k=0;k<2;k++)d.push({c,v:String(n)});for(let v of ["skip","+2","reverse"])for(let k=0;k<2;k++)d.push({c,v})}for(let k=0;k<4;k++){d.push({c:"wild",v:"wild"},{c:"wild",v:"+4"})}return shuffle(d)}
function createState(g, players){
 const s={game:g,gameId:crypto.randomUUID(),turn:0,players:players.map(p=>({...p,hand:[]})),done:false,log:[]};
 if(g==="durak"){
  // Сначала раздаём карты, и только затем выбираем козырь из оставшейся колоды.
  // Одна физическая карта хранится только в deck; trumpCard — её отображаемая ссылка-копия.
  s.deck=deck36().map(c=>({...c,id:`${c.r}${c.s}`}));
  for(let p of s.players)p.hand=s.deck.splice(0,6);
  s.trumpCard={...s.deck[0]};s.trump=s.trumpCard.s;
  s.deck.push(s.deck.shift()); // козырь лежит последним в колоде
  s.table=[];s.attacker=0;s.defender=1;s.phase="attack";
 }
 if(g==="uno"){s.deck=unoDeck();for(let p of s.players)p.hand=s.deck.splice(0,7);s.top=s.deck.pop();while(["wild","+4"].includes(s.top.v)){s.deck.unshift(s.top);s.top=s.deck.pop()}s.color=s.top.c;s.direction=1;s.turn=0;s.phase="play";}
 if(g==="twentyone"){s.deck=deck52();s.dealer=[];s.phase="playing";for(let p of s.players){p.hand=s.deck.splice(0,2);p.stand=false;p.score=0}}
 return s;
}
function log(s,t){s.log.unshift(t);s.log=s.log.slice(0,5)}
function current(s){return s.players[s.turn]}
function refillDurak(s){for(let idx of [s.attacker,s.defender])while(s.players[idx].hand.length<6&&s.deck.length)s.players[idx].hand.push(s.deck.shift())}
function finishDurak(s){if(s.players.every(p=>p.hand.length===0)&&s.deck.length===0){s.done=true;s.winner="Ничья";s.winnerId=null;return}for(let p of s.players)if(p.hand.length===0&&s.deck.length===0){s.done=true;s.winner=p.name;s.winnerId=p.id;return}}
function actDurak(s,uid,action,cardIndex,indices=[]){
 let pidx=s.players.findIndex(p=>p.id===uid);if(s.done)return "Игра окончена";
 if(action==="playMany"){
  if(pidx!==s.attacker)return "Сейчас ход другого игрока";
  const chosen=[...new Set(indices)].sort((a,b)=>b-a);
  if(!chosen.length)return "Выбери карты";
  if(chosen.some(i=>!Number.isInteger(i)||i<0||i>=s.players[pidx].hand.length))return "Одна из карт уже недоступна";
  const cards=chosen.map(i=>s.players[pidx].hand[i]);
  if(new Set(cards.map(c=>c.id||`${c.r}${c.s}`)).size!==cards.length)return "Нельзя положить одну карту дважды";
  const ranks=new Set(cards.map(c=>c.v));
  if(ranks.size!==1)return "Одновременно можно положить только карты одного достоинства";
  if(s.table.length+cards.length>Math.min(6,s.players[s.defender].hand.length+s.table.filter(t=>t.d).length))return "Нельзя подкинуть больше карт, чем у защитника";
  if(s.table.length&&!s.table.some(t=>t.a.v===cards[0].v||t.d?.v===cards[0].v))return "Можно подкидывать только достоинство, уже лежащее на столе";
  for(const i of chosen)s.players[pidx].hand.splice(i,1);
  s.table.push(...cards.reverse().map(c=>({a:c,d:null})));s.phase="defend";
  log(s,`${s.players[pidx].name} положил ${cards.length} карт`);return;
 }
 if(s.phase==="attack"||s.phase==="defend"){
  if(action==="play")return "Выбери карты и нажми «Положить карты»";
  if(action==="end"&&pidx===s.attacker&&s.table.length&&s.table.every(x=>x.d)){
   refillDurak(s);s.table=[];[s.attacker,s.defender]=[s.defender,s.attacker];s.phase="attack";log(s,"Карты отбиты, смена хода");finishDurak(s);return;
  }
 }
 if(s.phase==="defend"&&pidx===s.defender){
  let t=s.table.find(x=>!x.d);
  if(action==="cover"){
   if(!t)return "Все карты уже отбиты";
   let c=s.players[pidx].hand.splice(cardIndex,1)[0];if(!c)return "Нет такой карты";
   let beats=c.s===t.a.s?c.v>t.a.v:c.s===s.trump&&t.a.s!==s.trump;
   if(!beats){s.players[pidx].hand.splice(cardIndex,0,c);return "Эта карта не бьёт атакующую"}
   t.d=c;log(s,`${s.players[pidx].name} отбился`);if(s.table.every(x=>x.d))s.phase="attack";return;
  }
  if(action==="take"){
   // Защитник забирает карты и пропускает следующую атаку.
   // Текущий атакующий сохраняет роль и начинает следующий заход.
   s.players[pidx].hand.push(...s.table.flatMap(x=>[x.a,x.d].filter(Boolean)));
   s.table=[];
   s.phase="attack";
   log(s,`${s.players[pidx].name} забрал карты и пропускает ход; ${s.players[s.attacker].name} атакует снова`);
   refillDurak(s);
   finishDurak(s);
   return;
  }
 }
 if(action==="end"&&pidx===s.attacker&&s.table.length&&!s.table.every(x=>x.d))return "Сначала защитник должен отбиться или забрать карты";
 return "Сейчас не твой ход";
}
function actUno(s,uid,action,index,color){
 let i=s.players.findIndex(p=>p.id===uid);if(i!==s.turn||s.done)return "Сейчас не твой ход";let p=s.players[i],n=(i+s.direction+s.players.length)%s.players.length;
 if(action==="draw"){if(!s.deck.length)s.deck=unoDeck();p.hand.push(s.deck.pop());log(s,p.name+" взял карту");s.turn=n;return}
 let c=p.hand[index];if(!c)return "Карта не найдена";
 if(!(c.c==="wild"||c.c===s.color||c.v===s.top.v))return "Карта не подходит по цвету или значению";
 p.hand.splice(index,1);s.top=c;if(c.c==="wild"){s.color=color||"blue"}else s.color=c.c;
 if(c.v==="+2"){for(let k=0;k<2;k++){if(!s.deck.length)s.deck=unoDeck();s.players[n].hand.push(s.deck.pop())}n=(n+s.direction+s.players.length)%s.players.length}
 if(c.v==="+4"){for(let k=0;k<4;k++){if(!s.deck.length)s.deck=unoDeck();s.players[n].hand.push(s.deck.pop())}n=(n+s.direction+s.players.length)%s.players.length}
 if(c.v==="skip")n=(n+s.direction+s.players.length)%s.players.length;
 if(c.v==="reverse"){s.direction*=-1;if(s.players.length===2)n=i}
 if(!p.hand.length){s.done=true;s.winner=p.name;s.winnerId=p.id;log(s,p.name+" выиграл в UNO!");return}
 s.turn=n;log(s,p.name+" сыграл "+c.v);return;
}
function act21(s,uid,action,index){
 let i=s.players.findIndex(p=>p.id===uid),p=s.players[i];if(s.done||p.stand)return "Твой ход уже завершён";
 if(action==="hit"){if(!s.deck.length)s.deck=deck52();p.hand.push(s.deck.pop());if(score(p.hand)>21){p.stand=true;log(s,p.name+" перебрал");}return}
 if(action==="stand"){p.stand=true;log(s,p.name+" остановился")}
 if(s.players.every(x=>x.stand)){s.dealer=[s.deck.pop(),s.deck.pop()];while(score(s.dealer)<17)s.dealer.push(s.deck.pop());for(let x of s.players)x.score=score(x.hand);s.done=true;let ds=score(s.dealer);s.results=s.players.map(x=>({id:x.id,name:x.name,score:x.score,result:x.score>21?"Перебор":ds>21||x.score>ds?"Победа":x.score===ds?"Ничья":"Проигрыш"}));log(s,"Раздача завершена")}
}
function score(hand){let total=hand.reduce((a,c)=>a+(c.v||0),0),aces=hand.filter(c=>c.r==="Т").length;while(total>21&&aces-- >0)total-=10;return total}
function cardHTML(c,idx,clickable=true){
 if(c?.r&&c?.s){const col=RANKS.indexOf(c.r),row=SUITS.indexOf(c.s);const label=`${c.r} ${c.s}`;return `<button class="playing-card sprite-card ${row===1||row===2?"redcard":""}" style="background-position:${(col/8*100).toFixed(5)}% ${(row/3*100).toFixed(5)}%" aria-label="${safe(label)}" title="${safe(label)}" ${clickable?`data-card="${idx}"`:"disabled"}></button>`}
 const label=c?.c?({red:"♥",yellow:"●",green:"♣",blue:"♦",wild:"✦"}[c.c]+" "+c.v):"";return `<button class="playing-card" ${clickable?`data-card="${idx}"`:"disabled"}>${safe(label)}</button>`
}

let socket=null, socketReady=null, seenActions=new Set(), guestSyncTimer=null, lobbyHeartbeat=null;
const lobbyRooms={};
function topic(){return room?.topic}
function wsUrl(){return (location.protocol==="https:"?"wss://":"ws://")+location.host+"/ws"}
function connectSocket(){
 if(socket&&socket.readyState===WebSocket.OPEN)return Promise.resolve(socket);
 if(socketReady)return socketReady;
 socketReady=new Promise((resolve,reject)=>{
  const ws=new WebSocket(wsUrl());socket=ws;
  const timeout=setTimeout(()=>{try{ws.close()}catch{};reject(new Error("Тайм-аут подключения к серверу"))},10000);
  ws.addEventListener("open",()=>{clearTimeout(timeout);socketReady=null;resolve(ws);ws.send(JSON.stringify({type:"lobbySnapshot"}));},{once:true});
  ws.addEventListener("error",()=>{clearTimeout(timeout);socketReady=null;reject(new Error("Не удалось подключиться к WebSocket-серверу"))},{once:true});
  ws.addEventListener("message",ev=>{try{const m=JSON.parse(ev.data);handleServerMessage(m)}catch(e){console.warn("WebSocket message",e)}});
  ws.addEventListener("close",()=>{socketReady=null;if(socket===ws)socket=null;if(room)toast("Связь с сервером потеряна. Переподключись к комнате.");});
 });
 return socketReady;
}
async function wsSend(data){
 const ws=await connectSocket();
 if(ws.readyState!==WebSocket.OPEN)throw new Error("Нет соединения с сервером");
 ws.send(JSON.stringify(data));
}
function sendRoomMessage(payload){if(!room) return Promise.reject(new Error("Комната не создана"));return wsSend({type:"roomMessage",topic:room.topic,payload})}
function publishLobby(type,extra={}){return wsSend({type:"lobbyPublish",event:{type,...extra}})}
function stopGuestSync(){if(guestSyncTimer){clearInterval(guestSyncTimer);guestSyncTimer=null}}
function startGuestSync(){stopGuestSync();if(!room||isHost())return;const request=()=>{if(!room||isHost()||room.state){stopGuestSync();return}sendRoomMessage({type:"hello",sender:room.me}).catch(e=>console.warn("state sync request",e))};request();guestSyncTimer=setInterval(request,2200)}
function handleServerMessage(m){
 if(m.type==="lobbySnapshot"){for(const r of (m.rooms||[]))lobbyRooms[r.topic]={...r,seen:Date.now()};renderRoomList();return}
 if(m.type==="lobbyEvent"){handleLobbyMessage(m.event);return}
 if(m.type==="roomMessage"){receive(m.payload);return}
 if(m.type==="roomRoster"){
  if(!room||room.topic!==m.topic||!Array.isArray(m.players))return;
  room.host=m.host||room.host;
  room.players=m.players;
  renderPlayers();
  if(isHost()){
   roomAnnouncement("update");
   for(const player of room.players){if(player.id!==room.me)persist(player.id)}
  }
  return;
 }
 if(m.type==="roomJoined"){
  if(!room)return;
  if(room.topic && room.topic!==m.topic)return;
  room.topic=m.topic;room.code=m.code||room.code;room.game=m.game||room.game;room.host=m.host;
  room.players=m.players||room.players;
  $("roomcode").textContent=`Код комнаты: ${room.code}`;
  $("title").textContent=roomGameName(room.game);
  renderPlayers();
  if(!isHost())startGuestSync();
  return;
 }
 if(m.type==="roomError"){toast(m.message||"Не удалось войти в комнату");return}
}
async function receive(data){
 if(!room||!data||data.sender===room.me)return;
 if(data.type==="profile"&&isHost()&&data.player){const existing=room.players.find(p=>p.id===data.player.id);if(existing)Object.assign(existing,data.player);if(room.state){const sp=room.state.players.find(p=>p.id===data.player.id);if(sp)Object.assign(sp,data.player)}await persist();if(room.state)renderGame();return}
 if(data.type==="hello"||data.type==="join"){
  if(!isHost())return;
  if(data.type==="join"&&!room.players.some(p=>p.id===data.player.id)){
   const limit=room.game==="durak"?2:6;
   if(room.players.length>=limit){await sendRoomMessage({type:"full",target:data.player.id,sender:room.me});return}
   room.players.push(data.player);renderPlayers();await roomAnnouncement("update");
  }
  await persist(data.type==="join"?(data.player?.id||null):data.sender);return;
 }
 if(data.type==="disconnect"&&isHost()){
  room.players=room.players.filter(p=>p.id!==data.playerId);
  if(room.state){room.state.players=room.state.players.filter(p=>p.id!==data.playerId);if(room.state.players.length<2){room.state.done=true;room.state.winner="Партия завершена";}}
  renderPlayers();await persist();await roomAnnouncement("update");if(room.state)renderGame();return;
 }
 if(data.type==="full"&&data.target===room.me){toast("Комната заполнена");return}
 if(data.type==="state"){
  if(data.target&&data.target!==room.me)return;
  selectedDurakCards.clear();const myId=room.me,myTopic=room.topic;room={...data.room,me:myId,topic:myTopic,code:myTopic};renderPlayers();if(room.state){stopGuestSync();renderGame()}else if(!isHost()){startGuestSync()}return;
 }
 if(data.type==="action"&&isHost()){
  if(seenActions.has(data.id))return;seenActions.add(data.id);if(seenActions.size>500)seenActions.clear();
  const msg=applyAction(data.playerId,data.action,data.index,data.color,data.indices);
  if(msg)await sendRoomMessage({type:"notice",target:data.playerId,text:msg,sender:room.me});
  await persist();if(room.state)renderGame();return;
 }
 if(data.type==="notice"&&data.target===room.me)toast(data.text);
}
async function persist(target=null){if(!room||!isHost())return false;try{const copy={...room};delete copy.me;delete copy.topic;await sendRoomMessage({type:"state",sender:room.me,target,room:copy});return true}catch(e){toast("Не удалось отправить состояние: "+e.message);return false}}
function applyAction(uid,action,index,color,indices){if(!room?.state)return "Игра ещё не началась";const s=room.state;let msg;if(s.game==="durak")msg=actDurak(s,uid,action,index,indices);if(s.game==="uno")msg=actUno(s,uid,action,index,color);if(s.game==="twentyone")msg=act21(s,uid,action,index);return msg||null}
async function dispatch(action,index,color,indices){if(!room?.state)return;if(isHost()){const msg=applyAction(room.me,action,index,color,indices);if(msg){toast(msg);return}await persist();renderGame()}else{try{await sendRoomMessage({type:"action",id:crypto.randomUUID(),playerId:room.me,action,index,color,indices,sender:room.me})}catch(e){toast("Не удалось отправить ход: "+e.message)}}}
const LOBBY_ROOM_TTL=5*60*1000;
function roomGameName(g){return ({durak:"Дурак",uno:"UNO",twentyone:"Очко"})[g]||g}
function roomCardHTML(r){return `<article class="room-card"><div class="room-info"><b>${safe(roomGameName(r.game))}</b><small>${safe(r.hostName||"Игрок")} · ${Number(r.count)||1}/${r.limit||6} игроков</small></div><button class="enter-room" data-topic="${safe(r.topic)}" data-game="${safe(r.game)}">Войти →</button></article>`}
function renderRoomList(){const el=$("roomlist");if(!el)return;const rows=Object.values(lobbyRooms).filter(r=>Date.now()-(r.seen||0)<LOBBY_ROOM_TTL).sort((a,b)=>b.seen-a.seen);el.innerHTML=rows.length?rows.map(roomCardHTML).join(""):`<div class="empty-rooms">Пока нет открытых комнат. Создай первую!</div>`;el.querySelectorAll(".enter-room").forEach(b=>b.onclick=()=>joinRoom(b.dataset.topic,b.dataset.game))}
function listenLobby(){return connectSocket().then(ws=>ws.send(JSON.stringify({type:"lobbySnapshot"}))).catch(e=>{console.warn("lobby connection",e);$("roomlist").innerHTML='<div class="empty-rooms">Сервер временно недоступен. Попробуй обновить.</div>'})}
function handleLobbyMessage(ev){try{const m=ev,r=m.room;if(!r?.topic)return;if(m.type==="close")delete lobbyRooms[r.topic];else if(m.type==="open"||m.type==="update"){lobbyRooms[r.topic]={topic:r.topic,game:r.game,hostName:r.hostName,count:r.count,limit:r.limit,seen:Date.now()};}renderRoomList()}catch{}}
async function roomAnnouncement(type="update"){if(!room||!isHost())return false;try{await publishLobby(type,{room:{topic:room.topic,game:room.game,hostName:name(),count:room.players.length,limit:room.game==="durak"?2:6}});return true}catch(e){console.warn("room announcement",e);toast("Не удалось обновить список комнат: "+e.message);return false}}
function topicCode(){const a="ABCDEFGHJKLMNPQRSTUVWXYZ23456789";return "cardhub-"+Array.from(crypto.getRandomValues(new Uint8Array(20)),x=>a[x%a.length]).join("")}
function inviteCode(){const a="ABCDEFGHJKLMNPQRSTUVWXYZ23456789";return Array.from(crypto.getRandomValues(new Uint8Array(6)),x=>a[x%a.length]).join("")}
async function create(){
 const id=crypto.randomUUID(), invite=inviteCode();
 room={topic:topicCode(),code:invite,game,host:id,me:id,players:[{id,...profilePayload()}],state:null};
 seenActions.clear();
 try{
  await connectSocket();
  await wsSend({type:"createRoom",room:{topic:room.topic,code:invite,game:room.game,host:id,players:room.players,hostName:name(),limit:room.game==="durak"?2:6}});
  show("lobby");$("roomcode").textContent=`Код комнаты: ${invite}`;$("title").textContent=roomGameName(room.game);
  renderPlayers();await roomAnnouncement("open");
  if(lobbyHeartbeat)clearInterval(lobbyHeartbeat);
  lobbyHeartbeat=setInterval(()=>roomAnnouncement("update"),30000);
  toast("Комната создана! Отправь маме код.");
 }catch(e){toast("Не удалось создать комнату: "+e.message);room=null}
}
async function joinRoom(topicOrCode,selectedGame){
 const id=crypto.randomUUID(), value=String(topicOrCode||"").trim().toUpperCase();
 const isCode=/^[A-HJ-NP-Z2-9]{6}$/.test(value);
 stopGuestSync();
 room={topic:isCode?null:value,code:isCode?value:value,game:selectedGame||"durak",host:null,me:id,players:[{id,...profilePayload()}],state:null};
 seenActions.clear();
 try{
  await connectSocket();show("lobby");$("roomcode").textContent="Подключаемся…";
  $("title").textContent=roomGameName(room.game);$("players").innerHTML="Подключение…";
  await wsSend({type:"joinRoom",...(isCode?{code:value}:{topic:value}),player:{id,...profilePayload()}});
  setTimeout(()=>{if(room&&!room.state&&room.topic)toast("Ожидаем синхронизацию с ведущим…")},5000);
 }catch(e){toast("Не удалось войти: "+e.message);stopGuestSync();room=null}
}
async function joinByCode(){
 const value=$("roomCodeInput")?.value.trim().toUpperCase();
 if(!value){toast("Введи код комнаты");return}
 if(!/^[A-HJ-NP-Z2-9]{6}$/.test(value)){toast("Код должен состоять из 6 символов");return}
 await joinRoom(value,"durak");
}
function renderPlayers(){$("players").innerHTML=room.players.map(p=>`<span class="player">${safe(p.name)} ${p.id===room.host?"♛":""} ${p.id===room.me?"(ты)":""}</span>`).join("");$("start").disabled=room.players.length<2||!isHost();$("start").textContent=isHost()?"Начать игру":"Ждём ведущего"}
async function startGame(){if(!isHost()||room.players.length<2)return;selectedDurakCards.clear();room.state=createState(room.game,room.players);const sent=await persist();renderGame();if(!sent)toast("Игра открыта у тебя, но отправка сопернику не удалась. Соперник продолжит запрашивать состояние.");else toast("Игра запущена для всех игроков")}
function backDeckHTML(extra=""){return `<div class="deck-stack ${extra}" aria-label="Колода карт"><span></span><span></span><div class="card-back"><b>♠</b><small>CardHub</small></div></div>`}
function renderGame(){let s=room.state;if(!s)return;show("game");$("kind").textContent=({durak:"ДУРАК",uno:"UNO",twentyone:"ОЧКО"})[s.game];let p=s.players.find(x=>x.id===room.me);if(!p)return;
 if(s.done)recordFinishedGame(s);
 const isDurakAttacker=s.game==="durak"&&s.players[s.attacker].id===room.me;
 const isDurakDefender=s.game==="durak"&&s.players[s.defender].id===room.me;
 const myTurn=s.game==="durak"?(isDurakAttacker||(s.phase==="defend"&&isDurakDefender)):s.game==="uno"?s.players[s.turn].id===room.me:!p.stand;
 $("status").textContent=s.done?`Победитель: ${s.winner||"—"}`:s.game==="durak"?(isDurakAttacker?"Твой ход":isDurakDefender&&s.phase==="defend"?"Твой ход — защита":`Ходит ${s.players[s.attacker].name}`):myTurn?"Твой ход":s.game==="uno"?`Ход: ${s.players[s.turn].name}`:"Ожидание хода";
 let table=$("table");table.className="table felt-table";
 if(s.game==="durak"){
  const trumpCard=s.trumpCard;
  const trumpVisible=s.deck.some(c=>c.id===s.trumpCard?.id);
  const opponent=s.players.find(x=>x.id!==room.me);
  const opponentBacks=Array.from({length:Math.min(opponent?.hand.length||0,8)},(_,i)=>`<i class="opponent-back" style="--i:${i}"></i>`).join("");
  table.innerHTML=`
   <div class="felt-watermark suit-club">♣</div><div class="felt-watermark suit-spade">♠</div>
   <div class="seat seat-opponent"><button class="avatar profile-open" data-profile-id="${safe(opponent?.id||"")}" aria-label="Профиль соперника">${avatarHTML(opponent)}</button><div class="seat-meta"><b>${safe(opponent?.name||"Соперник")}</b><small>${opponent?.hand.length||0} карт</small>${playerStatsMarkup(opponent)}</div><div class="opponent-fan">${opponentBacks}</div></div>
   <div class="trump-zone">${trumpVisible?`<div class="trump-card">${cardHTML(trumpCard,0,false)}</div>`:`<div class="trump-outline"><b>${safe(trumpCard?.r||"")}</b><strong>${safe(trumpCard?.s||s.trump||"")}</strong></div>`}<div class="deck-count">В колоде: <b>${s.deck.length}</b></div></div>
   <div class="table-play-zone">${s.table.map((t,i)=>`<span class="duel" style="--deal:${i}">${cardHTML(t.a,0,false)}${t.d?cardHTML(t.d,0,false):`<span class="cover-slot">?</span>`}</span>`).join("")||`<div class="table-empty"><span>♠</span><small>Ожидание первого хода</small></div>`}</div>
   <div class="seat seat-self"><button class="avatar avatar-self profile-open" data-profile-id="${safe(p.id)}" aria-label="Твой профиль">${avatarHTML(p)}</button><div class="seat-meta"><b>Вы</b><small>${p.hand.length} карт</small>${playerStatsMarkup(p)}</div></div>`;
 }else if(s.game==="uno"){
  table.innerHTML=`<div class="table-topline"><span class="table-pill">Колода: <b>${s.deck.length}</b></span><span class="table-pill">Направление: <b>${s.direction===1?"→":"←"}</b></span></div><div class="durak-center uno-center">${backDeckHTML()}<div class="table-play-zone">${cardHTML(s.top,0,false)}</div><div class="table-pill">Цвет: <b>${s.color}</b></div></div>`;
 }else{
  table.innerHTML=`<div class="table-topline"><span class="table-pill">Колода: <b>${s.deck.length}</b></span></div><div class="durak-center">${backDeckHTML()}<div class="table-play-zone">${s.dealer?.length?s.dealer.map(c=>cardHTML(c,0,false)).join(""):`<div class="table-empty"><b>Дилер</b><small>Карты откроются в конце</small></div>`}</div><div class="table-pill">${s.dealer?.length?"Очки дилера: "+score(s.dealer):"Твои очки: "+score(p.hand)}</div></div>`;
 }
 table.querySelectorAll(".profile-open").forEach(b=>b.onclick=()=>openPlayerProfile(b.dataset.profileId));
 $("hand").innerHTML=`<div class="hand-label">ВАШИ КАРТЫ <span>${p.hand.length}</span></div><div class="hand-cards">${p.hand.map((c,i)=>cardHTML(c,i,!!myTurn&&!s.done)).join("")}</div>`;
 $("hand").querySelectorAll("[data-card]").forEach(b=>b.onclick=()=>{let i=Number(b.dataset.card);if(s.game==="durak"){
  if(isDurakAttacker){if(selectedDurakCards.has(i))selectedDurakCards.delete(i);else selectedDurakCards.add(i);renderGame()}
  else dispatch("cover",i);
 }else if(s.game==="uno"){let color=cColorPrompt(p.hand[i]);dispatch("play",i,color)}});
 if(s.game==="durak"){$("hand").querySelectorAll("[data-card]").forEach(b=>{if(selectedDurakCards.has(Number(b.dataset.card)))b.classList.add("selected-card")})}
 $("message").textContent=s.done?(s.results?s.results.map(x=>`${x.name}: ${x.score} — ${x.result}`).join(" · "):"Партия завершена"):(s.log||[]).join(" · ");
 let actions=$("actions");actions.innerHTML="";const btn=(txt,fn,disabled=false)=>{let b=document.createElement("button");b.className="action-btn";b.textContent=txt;b.disabled=disabled;b.onclick=fn;actions.append(b)};
 if(!s.done){if(s.game==="durak"){
  if(s.players[s.attacker].id===room.me){const canFinish=s.table.length>0&&s.table.every(x=>x.d);const hasSelection=selectedDurakCards.size>0;const label=hasSelection?`Положить карты · ${selectedDurakCards.size}`:canFinish?"Завершить ход":"Выберите карты";btn(label,()=>{if(selectedDurakCards.size){const ids=[...selectedDurakCards].sort((a,b)=>a-b);selectedDurakCards.clear();dispatch("playMany",null,null,ids)}else if(canFinish)dispatch("end")},!hasSelection&&!canFinish)}
  if(s.phase==="defend"&&s.players[s.defender].id===room.me)btn("Забрать карты",()=>dispatch("take"));
 }if(s.game==="uno"&&s.players[s.turn].id===room.me)btn("Взять карту",()=>dispatch("draw"));if(s.game==="twentyone"&&!p.stand){btn("Ещё карту",()=>dispatch("hit"));btn("Хватит",()=>dispatch("stand"))}}
 if(s.done)btn("Новая раздача",()=>startGame(),!isHost());
}
function cColorPrompt(c){if(c?.c!=="wild")return c?.c;let v=prompt("Выбери цвет: red, yellow, green или blue","blue");return UNO_COLORS.includes(v)?v:"blue"}
document.querySelectorAll(".pick").forEach(b=>b.onclick=()=>{document.querySelectorAll(".pick").forEach(x=>x.classList.remove("active"));b.classList.add("active");game=b.dataset.game});
$("openProfile").onclick=openOwnProfile;$("closeProfile").onclick=closeOwnProfile;$("closePlayerProfile").onclick=()=>$("playerProfileModal").classList.add("hidden");$("profileModal").addEventListener("click",e=>{if(e.target===$("profileModal"))closeOwnProfile()});$("playerProfileModal").addEventListener("click",e=>{if(e.target===$("playerProfileModal"))$("playerProfileModal").classList.add("hidden")});$("avatarPick").onclick=()=>$("avatarFile").click();$("avatarFile").onchange=async e=>{const file=e.target.files?.[0];if(!file)return;if(!file.type.startsWith("image/")){toast("Выбери изображение");return}try{const url=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>{const img=new Image();img.onload=()=>{const c=document.createElement("canvas"),size=80;c.width=size;c.height=size;const ctx=c.getContext("2d"),scale=Math.max(size/img.width,size/img.height),w=img.width*scale,h=img.height*scale;ctx.drawImage(img,(size-w)/2,(size-h)/2,w,h);resolve(c.toDataURL("image/jpeg",.48))};img.onerror=reject;img.src=reader.result};reader.onerror=reject;reader.readAsDataURL(file)});profile.avatar=url;saveProfileData();toast("Аватар обновлён")}catch{toast("Не удалось обработать изображение")}};$("saveProfile").onclick=()=>{const n=$("profileName").value.trim().slice(0,18);if(!n){toast("Введи никнейм");return}profile.name=n;saveProfileData();if(room){const player=room.players.find(x=>x.id===room.me);if(player)Object.assign(player,profilePayload());if(room.state){const current=room.state.players.find(x=>x.id===room.me);if(current)Object.assign(current,profilePayload())}if(isHost())persist();else sendRoomMessage({type:"profile",player:{id:room.me,...profilePayload()},sender:room.me}).catch(()=>{})}closeOwnProfile();toast("Профиль сохранён")};syncProfileUI();
$("create").onclick=create;
if($("joinByCode"))$("joinByCode").onclick=joinByCode;
if($("roomCodeInput"))$("roomCodeInput").addEventListener("keydown",e=>{if(e.key==="Enter")joinByCode()});
$("refreshRooms").onclick=()=>{Object.keys(lobbyRooms).forEach(k=>delete lobbyRooms[k]);listenLobby();toast("Обновляем список комнат…")};$("start").onclick=startGame;$("leave").onclick=async()=>{if(room){const oldRoom=room;if(isHost())await publishLobby("close",{room:{topic:oldRoom.topic}}).catch(()=>{});await wsSend({type:"leaveRoom",topic:oldRoom.topic,playerId:oldRoom.me}).catch(()=>{});}if(lobbyHeartbeat)clearInterval(lobbyHeartbeat);stopGuestSync();room=null;show("home")};$("back").onclick=()=>show("lobby");
listenLobby();setInterval(renderRoomList,15000);if("serviceWorker"in navigator)addEventListener("load",()=>navigator.serviceWorker.register("./sw.js").catch(()=>{}));
