import React, { useState } from 'react';
import { ArrowUpRight, ChevronRight } from 'lucide-react';
import { openCardGameBuy } from '../../lib/cardGame';
import { stripeProducts } from '../../stripe-config';

interface LandingPageProps {
  onEnter: () => void;
  onPreOrder: () => void;
  onViewEvents?: () => void;
  onViewTopics?: () => void;
  onViewCommunity?: () => void;
  onViewGroups?: () => void;
  onViewTopicOfDay?: (topicId: string) => void;
  onCreateAccount?: () => void;
  onLogin?: () => void;
}

// Card-game-forward brand landing page (matches the Figma). Mobile-first: every
// section reflows to a single column on phones and approximates the 1440px
// desktop design at md+. Drives two actions: buy the deck, join the community.
export function LandingPage({ onEnter, onViewEvents, onViewCommunity, onCreateAccount, onLogin }: LandingPageProps) {
  const product = stripeProducts[0];
  const priceLabel = `CA$${(product?.price ?? 29.99).toFixed(2)}`;
  // How-to-Play starts collapsed so the page stays light; the button expands it.
  const [showHowToPlay, setShowHowToPlay] = useState(false);

  const scrollTo = (id: string) => {
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  const join = () => (onCreateAccount ?? onEnter)();

  return (
    <div className="font-dm bg-[#F8F5EE] text-[#182A53]">
      {/* ---------- Nav ---------- */}
      <nav className="sticky top-0 z-30 bg-[#F8F5EE]/95 backdrop-blur border-b border-[#DCDDD5]">
        <div className="max-w-[1440px] mx-auto px-5 md:px-16 h-20 md:h-24 flex items-center justify-between gap-4">
          <button onClick={onEnter} className="flex items-center gap-3 shrink-0" aria-label="Worship n Yaps home">
            <span className="w-11 h-11 md:w-[52px] md:h-[52px] rounded-xl bg-[#2650EB] flex items-center justify-center text-white font-logo text-lg">WnY</span>
            <span className="font-logo text-[#2650EB] text-lg md:text-[23px] hidden sm:inline">worship n yaps</span>
          </button>

          <div className="hidden md:flex items-center gap-8 text-[15px] font-medium text-[#182A53]">
            <button onClick={() => scrollTo('deck')} className="hover:text-[#2650EB] transition-colors">The cards</button>
            <button onClick={() => scrollTo('how')} className="hover:text-[#2650EB] transition-colors">How it works</button>
            <button onClick={() => scrollTo('community')} className="hover:text-[#2650EB] transition-colors">Community</button>
            <button onClick={() => onLogin?.()} className="hover:text-[#2650EB] transition-colors">Sign in</button>
          </div>

          <button
            onClick={join}
            className="inline-flex items-center gap-2 h-11 md:h-14 px-5 md:px-6 rounded-full bg-[#2650EB] text-white font-bold text-sm md:text-base hover:bg-[#1f43c9] transition-colors"
          >
            Join community <ArrowUpRight className="w-5 h-5" />
          </button>
        </div>
      </nav>

      {/* ---------- Hero ---------- */}
      <header className="bg-[#F8F5EE]">
        <div className="max-w-[1440px] mx-auto px-5 md:px-16 py-12 md:py-14 grid lg:grid-cols-2 gap-12 items-center">
          <div>
            <h1 className="font-logo text-[#2650EB] leading-[1.05] text-[clamp(2.75rem,8vw,5rem)]">
              Less small talk. More soul talk.
            </h1>
            <p className="mt-6 text-[#182A53] font-medium text-xl md:text-[25px] md:leading-[34px] max-w-xl">
              A card deck that starts the conversation — and a community that keeps it going.
            </p>
            <div className="mt-8">
              <button
                onClick={() => scrollTo('shop')}
                className="inline-flex items-center justify-between gap-3 h-14 px-7 rounded-full bg-[#2650EB] text-white font-bold hover:bg-[#1f43c9] transition-colors"
              >
                Buy the card · {priceLabel} <ArrowUpRight className="w-5 h-5" />
              </button>
            </div>
            <p className="mt-6 text-sm font-medium text-[#5B6272]">70 cards &nbsp;/&nbsp; 3–20 people &nbsp;/&nbsp; Free app, too</p>
          </div>

          {/* Photo collage */}
          <div className="relative h-[380px] sm:h-[440px] lg:h-[560px] mt-4 lg:mt-0">
            <div className="absolute right-0 top-4 w-[78%] h-[72%] rounded-[26px] bg-[#DCD7EF] rotate-[4deg]" />
            <img
              src="/shop/card-game-groups.jpg"
              alt="A Worship N Yaps gathering"
              className="absolute right-[2%] top-0 w-[74%] h-[70%] object-cover rounded-[26px] rotate-[4deg] shadow-lg"
              loading="eager"
            />
            <div className="absolute left-0 bottom-0 w-[46%] bg-white rounded-2xl shadow-[0_12px_28px_rgba(20,26,51,0.14)] -rotate-[7deg] p-2.5">
              <img src="/shop/card-game-main.jpg" alt="Worship n Yaps card game" className="w-full rounded-lg object-cover aspect-square" />
              <div className="text-[9px] md:text-[10px] font-bold tracking-wide text-[#2650EB] mt-2 mb-1 text-center">ONE DECK. SO MANY GOOD YAPS.</div>
            </div>
            <div className="absolute right-[6%] bottom-[2%] w-24 h-24 md:w-32 md:h-32 rounded-full bg-[#F9D865] rotate-[8deg] flex items-center justify-center text-center">
              <span className="font-logo text-[#182A53] text-base md:text-xl leading-tight px-2">70 cards. Deeper yaps.</span>
            </div>
          </div>
        </div>
      </header>

      {/* ---------- At a glance ---------- */}
      <section className="bg-[#2650EB] text-white">
        <div className="max-w-[1440px] mx-auto px-5 md:px-16 py-7 grid grid-cols-1 sm:grid-cols-3 gap-5 sm:gap-8 text-center sm:text-left">
          {[
            { n: '70', label: 'thoughtfully crafted cards' },
            { n: '3 topics', label: 'faith, relationships & lifestyle' },
            { n: 'One community', label: 'Calgary, Canada. Everywhere else too.' },
          ].map((s) => (
            <div key={s.n} className="sm:flex sm:items-baseline sm:gap-3">
              <div className="font-logo text-2xl md:text-[27px]">{s.n}</div>
              <div className="text-sm text-white/90">{s.label}</div>
            </div>
          ))}
        </div>
      </section>

      {/* ---------- How it works ---------- */}
      <section id="how" className="bg-[#F8F5EE]">
        <div className="max-w-[1440px] mx-auto px-5 md:px-16 py-16">
          <div className="grid lg:grid-cols-2 gap-6 lg:items-end mb-12">
            <h2 className="font-logo text-[#182A53] leading-[1.1] text-[clamp(2rem,5vw,3.2rem)]">Less pressure. More connection.</h2>
            <p className="text-[#5B6272] text-lg md:text-xl md:leading-[30px] max-w-lg">
              No need to have all the answers — just a little curiosity and your people.
            </p>
          </div>

          <div className="grid md:grid-cols-3 gap-10 md:gap-8">
            {[
              { n: '01', title: 'Gather your people', body: 'A few friends, your small group, or the family. Made for groups of 3–20.' },
              { n: '02', title: 'Draw a card. Open up.', body: 'Start with the question, explore the Bible references, then keep the conversation going.' },
              { n: '03', title: 'Keep growing together', body: 'Take the conversation beyond the table. Find gatherings and community in the app.' },
            ].map((s) => (
              <div key={s.n} className="border-t border-[#CDCEC6] pt-6">
                <div className="flex items-baseline gap-4">
                  <span className="font-logo text-[#2650EB] text-4xl">{s.n}</span>
                  <h3 className="font-bold text-xl md:text-[23px] text-[#182A53]">{s.title}</h3>
                </div>
                <p className="mt-4 text-[#5B6272] md:leading-[24px]">{s.body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ---------- Inside the deck ---------- */}
      <section id="deck" className="bg-[#EAE8F5]">
        <div className="max-w-[1440px] mx-auto px-5 md:px-16 py-16">
          <h2 className="font-logo text-[#182A53] leading-[1.1] text-[clamp(2rem,5.5vw,3.4rem)]">Big questions. Honest answers.</h2>
          <p className="mt-4 text-[#5B6272] text-lg md:text-[19px]">Faith, relationships, and real life — a conversation for every table.</p>

          <div className="mt-10 grid md:grid-cols-3 gap-6 md:gap-8">
            <DeckCard
              category="FAITH"
              question="How to be the light of the world?"
              verse="Matthew 5:14–16"
              followup="How can we be the light of Christ to others?"
              rotate="md:rotate-2"
            />
            <DeckCard
              category="RELATIONSHIPS"
              question="Am I the drama? Taking accountability.."
              verse="Matthew 7:3–5"
              followup="Who can call you out?"
              variant="blue"
              rotate="md:-rotate-1"
            />
            <DeckCard
              category="LIFESTYLE"
              question="How to honor your parents as an adult?"
              verse="Ephesians 6:2"
              followup="Is it high trust or low trust?"
              rotate="md:rotate-2"
            />
          </div>

        </div>
      </section>

      {/* ---------- How to play / host a Yap ---------- */}
      <section id="how-to-play" className="bg-[#F8F5EE] border-t border-[#DCDDD5]">
        <div className="max-w-[1100px] mx-auto px-5 md:px-16 py-16 text-center">
          <h2 className="font-logo text-[#182A53] leading-[1.1] text-[clamp(1.9rem,5vw,3rem)]">So, you want to host a Yap.</h2>
          <p className="mt-4 text-[#5B6272] max-w-2xl mx-auto md:text-lg">
            The same flow we use for in-person Yaps. Screenshot it or keep this open while you host.
          </p>

          {!showHowToPlay && (
            <button
              onClick={() => setShowHowToPlay(true)}
              className="mt-6 inline-flex items-center gap-2 px-6 py-3 rounded-full border border-[#C9CBBE] text-[#182A53] font-bold hover:bg-white transition-colors"
            >
              Learn how to host a Yap <ChevronRight className="w-5 h-5" />
            </button>
          )}

          {showHowToPlay && (
            <div className="mt-10 text-left space-y-6">
              {/* Create a vibe — vertical timeline */}
              <div className="rounded-3xl bg-white border border-[#E3E1D6] p-7 md:p-10">
                <h3 className="font-logo text-[#182A53] text-2xl md:text-3xl mb-8">How to create a vibe</h3>
                <div className="relative pl-6">
                  <div className="absolute left-[11px] top-2 bottom-2 w-px bg-[#E2E0D4]" aria-hidden="true" />
                  {[
                    { title: 'Fellowship', body: 'Open time to connect and build relationships.' },
                    { title: 'Communion', body: 'Share and eat food to build energy.' },
                    { title: 'Worship', body: 'Focus on God, which unites us.' },
                    { title: 'Prayer', body: 'Acknowledging God and conversing with Him.' },
                    { title: 'Yap', body: 'Conversation between people, not a sermon in one direction.' },
                    { title: 'Order and Freedom', body: 'Have a plan, but stay sensitive to the Holy Spirit and the people in the room.' },
                  ].map((step) => (
                    <div key={step.title} className="relative pl-6 pb-6 last:pb-0">
                      <span className="absolute -left-[19px] top-1 w-5 h-5 rounded-full border-4 border-white bg-[#2650EB]" aria-hidden="true" />
                      <div className="font-bold text-[#182A53] text-sm uppercase tracking-wider mb-1">{step.title}</div>
                      <p className="text-[#5B6272] text-sm leading-relaxed">{step.body}</p>
                    </div>
                  ))}
                </div>
              </div>

              {/* Roles */}
              <div className="rounded-3xl bg-white border border-[#E3E1D6] p-7 md:p-10">
                <h3 className="font-logo text-[#182A53] text-2xl md:text-3xl mb-8">Roles</h3>
                <div className="grid md:grid-cols-2 gap-5">
                  {[
                    { label: 'Host', points: ['Welcome everyone and set a good atmosphere', 'Help coordinate food', 'Explain house rules and considerations'] },
                    { label: 'Guest', points: ['Arrive on time', 'Bring food if possible', 'Serve others and help clean'] },
                    { label: 'Worship Leader', points: ['Come early to practice', 'Pick 2–3 God-focused songs', 'Keep it simple', 'After worship, share a short word or verse'] },
                    { label: 'Discussion Leader', points: ['Get the conversation going with an icebreaker', 'Help the group stay on topic', 'Use hand-raising to avoid interruptions'] },
                  ].map((role) => (
                    <div key={role.label} className="rounded-2xl border border-[#E3E1D6] p-5">
                      <span className="inline-block px-3 py-1 rounded-full text-xs font-bold mb-3 bg-[#EAE8F5] text-[#2650EB]">{role.label}</span>
                      <ul className="space-y-1.5">
                        {role.points.map((p) => (
                          <li key={p} className="flex items-start gap-2 text-sm text-[#182A53]/90 leading-relaxed">
                            <span className="text-[#2650EB] mt-1.5 leading-none">•</span>
                            <span>{p}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              </div>

              <div className="grid md:grid-cols-2 gap-6">
                {/* Good questions */}
                <div className="rounded-3xl bg-white border border-[#E3E1D6] p-7 md:p-9">
                  <h3 className="font-logo text-[#182A53] text-2xl mb-5">How to ask good questions</h3>
                  <ul className="space-y-2.5">
                    {[
                      'Consider the challenges we face and the choices we can make.',
                      'Find a relevant scripture and apply the principle.',
                      "Don't expose sin — expose heart, intentions, and positions.",
                      'Invite stories ("Tell me about a time when…").',
                      'Flip it on its head and see the other side.',
                      'Follow up: "Can you unpack that more?"',
                      'Silence is okay.',
                    ].map((q) => (
                      <li key={q} className="flex items-start gap-2 text-sm text-[#182A53]/90 leading-relaxed">
                        <span className="text-[#2650EB] mt-1.5 leading-none">•</span>
                        <span>{q}</span>
                      </li>
                    ))}
                  </ul>
                  <p className="text-xs text-[#5B6272] italic mt-5">In the gospels, Jesus spent a lot of time asking questions. Be like Jesus.</p>
                </div>

                {/* Icebreakers */}
                <div className="rounded-3xl bg-[#2650EB] text-white p-7 md:p-9 flex flex-col">
                  <h3 className="font-logo text-2xl mb-5">Ice breaker ideas</h3>
                  <ul className="space-y-3 flex-1">
                    {['What are you thankful for?', 'A testimony of what God has done this week?', 'Your favourite Bible verse?'].map((q) => (
                      <li key={q} className="flex items-start gap-2 text-base leading-relaxed">
                        <span className="mt-1.5 leading-none opacity-80">→</span>
                        <span>{q}</span>
                      </li>
                    ))}
                  </ul>
                  <p className="text-xs text-white/70 mt-5">Start with a fun question, then let the Yap follow.</p>
                </div>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* ---------- Shop the cards ---------- */}
      <section id="shop" className="bg-[#F8F5EE]">
        <div className="max-w-[1440px] mx-auto px-5 md:px-16 py-16 grid lg:grid-cols-2 gap-10 lg:gap-16 items-center">
          <div className="bg-white rounded-[26px] p-5 md:p-9">
            <img src="/shop/card-game-main.jpg" alt="Original Worship n Yaps card game" className="w-full rounded-2xl object-cover aspect-square" />
            <div className="text-[11px] font-bold tracking-wide text-[#2650EB] mt-5">70 CARDS &nbsp;/&nbsp; FAITH, RELATIONSHIPS &amp; LIFESTYLE</div>
          </div>

          <div>
            <h2 className="font-logo text-[#182A53] leading-[1.1] text-[clamp(2rem,5vw,3.2rem)]">Good yaps. In a little blue box.</h2>
            <h3 className="mt-6 font-bold text-xl md:text-[23px] text-[#182A53]">Worship n Yaps Card Game</h3>
            <p className="mt-2 text-[#5B6272] text-base md:text-lg md:leading-[27px] max-w-xl">
              For Bible studies, small groups, family devotions, and anyone who loves a good conversation.
            </p>
            <div className="mt-6 flex items-baseline gap-3 flex-wrap">
              <span className="font-bold text-[#182A53] text-3xl md:text-[35px]">{priceLabel}</span>
              <span className="text-sm text-[#5B6272]">+ shipping at checkout</span>
            </div>
            <div className="my-6 h-px bg-[#D5D6CD]" />
            <div className="text-[15px] font-medium text-[#182A53]">70 discussion cards &nbsp;·&nbsp; Groups of 3–20 &nbsp;·&nbsp; Free app</div>

            <button
              onClick={() => openCardGameBuy('canada')}
              className="mt-6 w-full inline-flex items-center justify-between gap-3 h-[58px] px-6 rounded-full bg-[#2650EB] text-white font-bold hover:bg-[#1f43c9] transition-colors"
            >
              Order on Amazon.ca <ArrowUpRight className="w-6 h-6" />
            </button>
            <button
              onClick={() => openCardGameBuy('intl')}
              className="mt-5 inline-flex items-center gap-1 font-bold text-[#2650EB] underline hover:no-underline"
            >
              Outside Canada? Buy with Stripe <ArrowUpRight className="w-4 h-4" />
            </button>
            <p className="mt-5 text-sm text-[#5B6272] md:leading-[22px] max-w-xl">
              Ships across Canada &amp; worldwide. Purchases support missionaries and ministries.
            </p>
          </div>
        </div>
      </section>

      {/* ---------- Find your community ---------- */}
      <section id="community" className="bg-[#2650EB] text-white">
        <div className="max-w-[1440px] mx-auto px-5 md:px-16 py-16 grid lg:grid-cols-2 gap-12 items-center">
          {/* Collage */}
          <div className="relative h-[420px] sm:h-[480px] order-2 lg:order-1">
            <div className="absolute left-2 top-6 w-[82%] h-[88%] rounded-[26px] bg-[#1C43CF] -rotate-[3deg]" />
            <img src="/shop/card-game-groups.jpg" alt="Friends opening up around the cards" className="absolute left-0 top-4 w-[58%] h-[78%] object-cover rounded-[22px] shadow-lg" />
            <img src="/shop/card-game-play-anywhere.jpg" alt="Yaps out in the world" className="absolute right-[4%] bottom-0 w-[54%] h-[66%] object-cover rounded-[22px] rotate-[5deg] shadow-lg" />
            <div className="absolute left-[12%] bottom-[2%] bg-[#F9D865] rounded-lg -rotate-[4deg] px-5 py-3">
              <span className="font-logo text-[#182A53] text-lg md:text-xl">There's a seat for you.</span>
            </div>
          </div>

          <div className="order-1 lg:order-2">
            <h2 className="font-logo text-white leading-[1.08] text-[clamp(2.25rem,6vw,3.9rem)]">Your people. Beyond Sunday.</h2>
            <p className="mt-5 text-white/90 text-lg md:text-[19px] md:leading-[28px] max-w-xl">
              The cards are just the beginning. The free app is your community toolkit — find gatherings near you, host without the hassle, and keep the conversation going all week.
            </p>

            <div className="mt-8 border-t border-[#6F8BF2]">
              <button onClick={() => onViewEvents?.()} className="w-full text-left py-6 border-b border-[#6F8BF2] flex gap-4 group">
                <span className="font-bold text-[#F9D865]">01</span>
                <span>
                  <span className="block font-bold text-xl md:text-[22px] group-hover:underline">Find events in your city</span>
                  <span className="block mt-1 text-white/85">Discover Bible studies, worship nights, and meetups happening near you.</span>
                </span>
              </button>
              <button onClick={() => onViewEvents?.()} className="w-full text-left py-6 border-b border-[#6F8BF2] flex gap-4 group">
                <span className="font-bold text-[#F9D865]">02</span>
                <span>
                  <span className="block font-bold text-xl md:text-[22px] group-hover:underline">Host without the hassle</span>
                  <span className="block mt-1 text-white/85">RSVPs, roles, food, announcements, and a group chat — all in one place.</span>
                </span>
              </button>
              <button onClick={() => (onViewCommunity ?? onEnter)()} className="w-full text-left py-6 flex gap-4 group">
                <span className="font-bold text-[#F9D865]">03</span>
                <span>
                  <span className="block font-bold text-xl md:text-[22px] group-hover:underline">Keep the conversation going</span>
                  <span className="block mt-1 text-white/85">Share a prayer, a testimony, or a question with the community.</span>
                </span>
              </button>
            </div>

            <button
              onClick={join}
              className="mt-8 inline-flex items-center justify-between gap-3 h-[58px] px-6 rounded-full bg-[#F8F5EE] text-[#2650EB] font-bold hover:bg-white transition-colors"
            >
              Join the community <ArrowUpRight className="w-6 h-6" />
            </button>
            <p className="mt-5 text-sm text-white/90">Free to join. Come as you are.</p>
          </div>
        </div>
      </section>

      {/* ---------- Footer ---------- */}
      <footer className="bg-[#F8F5EE] border-t border-[#DCDDD5]">
        <div className="max-w-[1440px] mx-auto px-5 md:px-16 py-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-sm text-[#5B6272]">
          <div className="flex items-center gap-2 font-logo text-[#2650EB]">
            <span className="w-8 h-8 rounded-lg bg-[#2650EB] flex items-center justify-center text-white text-xs">WnY</span>
            worship n yaps
          </div>
          <div className="flex items-center gap-5">
            <a href="/terms.html" className="hover:text-[#2650EB]">Terms</a>
            <a href="/privacy.html" className="hover:text-[#2650EB]">Privacy</a>
            <a href="/support.html" className="hover:text-[#2650EB]">Support</a>
            <button onClick={onEnter} className="font-bold text-[#2650EB]">Open the app</button>
          </div>
        </div>
      </footer>
    </div>
  );
}

// A single "taste of the deck" card. `blue` variant inverts the colors for the
// middle (RELATIONSHIPS) card; `rotate` is a desktop-only md: rotate class.
function DeckCard({
  category, question, verse, followup, variant, rotate,
}: {
  category: string;
  question: string;
  verse: string;
  followup: string;
  variant?: 'blue';
  rotate?: string;
}) {
  const dark = variant === 'blue';
  return (
    <div
      className={`rounded-[20px] p-6 md:p-7 shadow-[0_7px_15px_rgba(31,31,77,0.06)] ${rotate || ''} ${
        dark ? 'bg-[#2650EB]' : 'bg-white'
      }`}
    >
      <div className="flex items-center justify-between">
        <span className={`text-[11px] font-bold tracking-wide ${dark ? 'text-[#E3E8FF]' : 'text-[#2650EB]'}`}>{category}</span>
        <span className={`font-logo text-[15px] ${dark ? 'text-[#E3E8FF]' : 'text-[#2650EB]'}`}>WnY</span>
      </div>
      <h3 className={`mt-5 text-2xl md:text-[30px] md:leading-[37px] font-medium ${dark ? 'text-white' : 'text-[#182A53]'}`}>{question}</h3>
      <div className={`my-5 h-px ${dark ? 'bg-[#6482F3]' : 'bg-[#DEDFDB]'}`} />
      <div className={`text-[10px] font-bold tracking-wide ${dark ? 'text-[#E3E8FF]' : 'text-[#2650EB]'}`}>EXPLORE THE WORD</div>
      <div className={`mt-1 text-[17px] font-medium ${dark ? 'text-white' : 'text-[#182A53]'}`}>{verse}</div>
      <div className={`mt-6 text-[10px] font-bold tracking-wide ${dark ? 'text-[#E3E8FF]' : 'text-[#2650EB]'}`}>KEEP THE CONVERSATION GOING</div>
      <div className={`mt-1 text-[17px] ${dark ? 'text-white' : 'text-[#182A53]'}`}>{followup}</div>
    </div>
  );
}
