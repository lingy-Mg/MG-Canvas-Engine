/** The night market unfolds from the pages. Both crops share a single, offline illustration. */
export function PracticeIllustration({cover=false,complete=false}:{cover?:boolean;complete?:boolean}){
  return <div className="practice-art" aria-hidden="true">
    <svg viewBox={cover?"64 -49 412 412":"0 0 540 300"} fill="none" focusable="false">
      <defs>
        <linearGradient id="swap-sky" x2="0" y2="1">
          <stop stopColor="#0c1c39"/><stop offset=".44" stopColor="#194464"/><stop offset=".7" stopColor="#3c8091"/><stop offset="1" stopColor="#164361"/>
        </linearGradient>
        <radialGradient id="swap-glow">
          <stop stopColor="#ffb361" stopOpacity=".78"/><stop offset="1" stopColor="#ff9e65" stopOpacity="0"/>
        </radialGradient>
        <linearGradient id="swap-sun" x2="0" y2="1">
          <stop stopColor="#ffefaa"/><stop offset=".52" stopColor="#ffc165"/><stop offset="1" stopColor="#ef763d"/>
        </linearGradient>
        <linearGradient id="swap-paper" x2="1" y2=".3">
          <stop stopColor="#ffdf9c"/><stop offset=".27" stopColor="#fff7d6"/><stop offset=".46" stopColor="#ffd88f"/>
          <stop offset=".51" stopColor="#dc8755"/><stop offset=".59" stopColor="#ffe5a9"/><stop offset="1" stopColor="#fff9da"/>
        </linearGradient>
        <path id="swap-star" d="M0-9Q1-1 7 0Q1 1 0 9Q-1 1-7 0Q-1-1 0-9Z" fill="#fff7bc"/>
        <g id="swap-pine">
          <path d="M0 0v-62l-13 25h6l-11 18h10l-10 13h15v6" fill="#144d55"/>
          <path d="M0 0v-62l12 25H6l11 18H8L18-6H2v6" fill="#278480"/>
        </g>
        <g id="swap-shelf">
          <path fill="#ffe9a2" d="M0 0h27v37H0z"/>
          <path fill="#db5828" d="M2 7h4v8H2zm14-4h3v12h-3zM7 24h4v10H7zm14-1h4v11h-4z"/>
          <path fill="#198883" d="M7 5h4v10H7zm14-2 4 11-3 1-3-11zM2 21h4v13H2zm12 5h6v8h-6z"/>
          <path stroke="#673b32" strokeWidth="3" d="M0 16h27M0 35h27"/>
        </g>
      </defs>
      <path fill="url(#swap-sky)" d="M-300-126H840v440H-300z"/>
      <circle cx="265" cy="129" r="158" fill="url(#swap-glow)"/>
      <g stroke="#ffdc93" strokeWidth=".8" opacity=".38">
        <circle cx="265" cy="129" r="102"/><circle cx="265" cy="129" r="114" strokeDasharray="1 6"/>
        <path d="M-20 78Q130-15 281 42T590 10"/>
      </g>
      <circle fill="url(#swap-sun)" cx="265" cy="129" r="90"/>
      <g fill="#ffdc99">
        {[[12,53],[58,38],[86,90],[114,-15],[117,60],[133,12],[164,80],[178,28],[201,7],[235,-12],[280,18],[353,19],[385,-8],[373,79],[403,7],[422,76],[470,61],[443,33],[520,10],[496,100],[191,-23],[320,-30]].map(([cx,cy],i)=>
          <circle key={i} cx={cx} cy={cy} r={i%3===1?2:1.1}/>)}
        <use href="#swap-star" x="40" y="86"/><use href="#swap-star" x="142" y="46"/>
        <use href="#swap-star" x="223" y="27"/><use href="#swap-star" x="361" y="53"/>
        <use href="#swap-star" x="466" y="107"/><use href="#swap-star" x="504" y="42"/>
      </g>
      <path fill="#ffe7b2" opacity=".7" d="M25 124h188q-14-6-29-5-12-13-27-8-25-25-52 1-14-4-25 7zm276-26h166l-31-4q-14-19-36-7-23-19-48 4-19-3-25 4z"/>
      <path fill="#568f91" d="M-300 135 14 90 97 152l26-15 39 14 40-30 90 46 75-44 19 11 45-23 49 37 51-31 309-16v184H-300z"/>
      <path fill="#236272" d="m-300 113 328 22 59 33 45-11 82 38 106 3 99-57 18 7 56-33 28 12 45-21 274 34v148H-300z"/>
      <path fill="#164157" d="M-300 149Q-62 118 104 185T423 179T840 135v240H-300z"/>
      <path fill="#102d43" d="M-300 171Q0 157 118 208T436 204T840 147v298H-300z"/>
      <g fill="#0b2036">
        <path d="m-42 96 31 60h-12l36 42H2l45 33 3 59h-94zM51 129l20 48h-9l21 30h-9l23 34H15l22-34H27l15-30H32zm43 44 13 29h-5l17 33H70l16-33h-7zm398-36-22 51h9l-22 32h12l-19 24h87l-25-32h11l-22-29h10zm44-62-30 65h12l-26 35h15l-27 46h83z"/>
        <path d="M-300 205Q-40 170 108 233T434 234T840 180V600H-300z"/>
      </g>
      <g stroke="#5e9da7" strokeLinecap="round" opacity=".48">
        <path d="M49 254h51m-25 6h71m-76 16h24m15 6h81m176-4h80m-52-10h27m6-10h62m-307 34h55m61 4h58"/>
      </g>
      <ellipse cx="269" cy="263" rx="151" ry="17" fill="#061327" opacity=".72"/>
      {/* Curved boards, page edges and the two halves of the open spread. */}
      <path d="m99 217 70-59 195-3 76 63v10q-75-12-160 44-13 11-24 0-78-54-157-44Z" fill="#ac3828"/>
      <path d="m99 217 70-59 195-3 76 63q-75-9-160 46-13 11-24 0-78-56-157-47Z" fill="#ff7734"/>
      <path d="m111 213 13-24 121 12 25 30 118-42h27l12 24q-71-1-157 46-88-51-159-46Z" fill="#eeb168"/>
      <path d="M113 207q76 0 150 45m-146-51q66 0 149 48m7 2q82-45 150-44m-145 39q82-46 142-45" stroke="#fff1b8" strokeWidth="2"/>
      <path d="m118 196 62-49q48-1 90 24 47-23 89-25l60 49q-81 0-149 57-72-57-152-56Z" fill="url(#swap-paper)"/>
      <path d="M119 196q81-3 151 56 68-58 148-57M132 188q78 1 134 53m139-53q-71 0-131 53" stroke="#ffeabc" strokeWidth="2"/>
      <path d="M161 185q63 6 95 38m128-37q-61 5-96 34m91-25q-16 1-30 7" stroke="#eeab6e" strokeWidth="1.5" strokeLinecap="round"/>
      <path d="M184 203q15 2 30 9l-14 15-2 29-11-11-15 2 6-28Z" fill="#d84825"/>
      <path d="M188 203q13 2 26 9l-14 14-22-7Z" fill="#ff6d32"/>
      {/* A bookshop with lit shelves and a striped awning. */}
      <use href="#swap-pine" transform="translate(187 176) scale(1.04)"/>
      <use href="#swap-pine" transform="translate(163 184) scale(.58)"/>
      <use href="#swap-pine" transform="translate(359 180) scale(1.22)"/>
      <use href="#swap-pine" transform="translate(380 184) scale(.67)"/>
      <path d="M181 182q17-21 37-12l32-5 85 3q19-4 31 15-38 15-96 30-61-22-89-31Z" fill="#13534e"/>
      <path d="m211 130 90-34 34 20v62l-67 27-57-25Z" fill="#943927"/>
      <path d="m211 130 57-10v85l-57-25Z" fill="#cb552c"/>
      <path fill="#99442a" d="M239 84V61l14 3v30Z"/>
      <path fill="#fd8a45" d="M246 84V63l9-4v27Z"/>
      <path d="m236 61 9 3 13-5" stroke="#653124" strokeWidth="5"/>
      <path d="m198 129 38-56 70 2-44 64Z" fill="#de4928"/>
      <path d="m198 129 64 10 5-5-59-12Z" fill="#ffae53"/>
      <path d="M219 119 243 83m-8 41 26-40m-10 43 29-42" stroke="#ff7c36" strokeWidth="3" strokeLinecap="round"/>
      <g transform="matrix(1 -.34 0 1 267 139)">
        <path d="M0 0 36-52 71 0v65H0Z" fill="#ffb85f"/>
        <path d="m-6 0 42-58L77 0" stroke="#7d3529" strokeLinejoin="round" strokeWidth="8"/>
        <path d="m-6-3 42-59L77-3" stroke="#ff6c33" strokeLinejoin="round" strokeLinecap="round" strokeWidth="5"/>
        <path fill="#8b422c" d="M6 6h59v59H6z"/>
        <path fill="#ffedab" d="M10 12h21v51H10zm27 4h24v35H37z"/>
        <path stroke="#93472b" strokeWidth="2.5" d="M20 17v26m-10-9h20m-20 9h20m19-28v35M37 33h24"/>
        <circle r="14" cy="-14" cx="35" fill="#163e42"/>
        <path fill="#fff0b5" d="M26-19q5-1 8 2v10q-3-3-8-2zm18 0q-5-1-8 2v10q3-3 8-2z"/>
        {[0,1,2,3,4,5,6].map(i=><path key={i} transform={`translate(${10*i})`} d="M0 0h10l6 12v4q-5 6-10 0v-4Z" fill={i%2?"#fff1c1":"#ee5526"}/>)}
      </g>
      <g transform="matrix(1 .37 0 1 216 139)">
        <use href="#swap-shelf" transform="scale(.7 .88)"/><use href="#swap-shelf" transform="translate(24 -5) scale(.75 1.05)"/>
      </g>
      <path d="m270 205 19-8 13 6-25 12Z" fill="#e79752"/>
      <g fill="#ff8037"><circle cx="195" cy="163" r="12"/><circle cx="207" cy="169" r="9"/><circle cx="348" cy="164" r="10"/></g>
      <path d="M194 183q-27-2-18-12t19 2q7-9 15-1 8-6 14 5t-5 12ZM330 183q-10-7-3-13t14 1q8-5 14 3 11-5 13 4t-14 7Z" fill="#218775"/>
      <path d="M132 91q18-33 52-9t30-14q-1-17-19-6-21 17 10 27m77-23q55-57 87-31t-5 39q-21 3-15-16 5-16 31-2t46-14"
        stroke="#fff5bb" strokeWidth="1.8" strokeLinecap="round" strokeDasharray="3 7"/>
      {!complete&&<g className="practice-plane">
        <path fill="#ff9a43" d="m382 43 61-21-31 46-8-14-11 5 2-11Z"/>
        <path fill="#fff3c1" d="m382 43 61-21-48 26zm22 11 39-32-31 46Z"/>
        <path fill="#e6512d" d="m393 59 50-37-39 32Z"/>
      </g>}
      <g className="practice-stars">
        <use href="#swap-star" x="95" y="153"/><use href="#swap-star" x="150" y="125"/>
        <use href="#swap-star" x="398" y="151"/><use href="#swap-star" x="449" y="194"/>
        <use href="#swap-star" x="145" y="237"/><use href="#swap-star" x="365" y="248"/>
      </g>
      <g fill="#ffc466">
        {[[128,176],[177,97],[120,118],[389,118],[405,141],[438,183],[454,161],[334,248],[376,230],[115,245],[143,259],[145,217]].map(([cx,cy],i)=>
          <circle key={i} cx={cx} cy={cy} r="2"/>)}
      </g>
      {complete&&<g transform="translate(422 79) rotate(12)">
        <g className="practice-seal">
          <path fill="#fe7238" d="M-28 16-41 76l21-11 13 17L3 25zm56 0 13 60-21-11L7 82-3 25Z"/>
          <circle r="43" fill="#ffc255" stroke="#fff0b6" strokeWidth="4"/>
          <circle r="33" fill="#184353" stroke="#e98b35" strokeWidth="3"/>
          <path d="m-15 0 10 11L16-12" stroke="#fff4bc" strokeWidth="8" strokeLinecap="round" strokeLinejoin="round"/>
          <use href="#swap-star" x="-47" y="32"/><use href="#swap-star" x="46" y="-34"/>
        </g>
      </g>}
    </svg>
  </div>;
}
