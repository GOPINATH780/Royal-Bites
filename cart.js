
let cartItems = [];

// AUTHENTICATION
function getAuthToken() {
    return localStorage.getItem('authToken') ||
           sessionStorage.getItem('authToken');
}

function getUserDetail(key) {
    return localStorage.getItem(key) ||
           sessionStorage.getItem(key) || '';
}

// LOAD RAZORPAY
function loadRazorpay() {
    return new Promise((resolve, reject) => {
        if (window.Razorpay) return resolve(true);

        const script = document.createElement('script');
        script.src = 'https://checkout.razorpay.com/v1/checkout.js';
        script.onload = () => resolve(true);
        script.onerror = () => reject(new Error('Razorpay failed to load.'));
        document.body.appendChild(script);
    });
}

// ADD TO CART
function addToCart(foodItem) {
    try {
        const name = foodItem.querySelector('h3').textContent;
        const price = foodItem.querySelector('.price').textContent;
        const image = foodItem.querySelector('img').src;
        const description = foodItem.querySelector('p').textContent;

        const item = {
            name,
            price: parseFloat(price.replace('₹', '').replace(/,/g, '')),
            image,
            description,
            quantity: 1
        };

        let cart = JSON.parse(localStorage.getItem('cart')) || [];
        const existingItem = cart.find(i => i.name === item.name);

        if (existingItem) existingItem.quantity++;
        else cart.push(item);

        localStorage.setItem('cart', JSON.stringify(cart));
        updateCartCount();
        showNotification('Success!', `${name} added to cart`, 'success');

    } catch (error) {
        console.error('Error adding to cart:', error);
        showNotification('Error', 'Failed to add item to cart', 'error');
    }
}

// DISPLAY CART
function displayCartItems() {
    const container = document.getElementById('cartItems');
    if (!container) return;

    const cart = JSON.parse(localStorage.getItem('cart')) || [];

    if (!cart.length) {
        container.innerHTML = '<p style="text-align:center;padding:20px;color:#D4AF37;">Your cart is empty</p>';
        updateSummary(0);
        return;
    }

    let html = '';
    let subtotal = 0;

    cart.forEach((item, index) => {
        subtotal += item.price * item.quantity;

        html += `
            <div class="cart-item">
                <img src="${item.image}" alt="${item.name}">
                <div class="item-details">
                    <h3>${item.name}</h3>
                    <p>${item.description}</p>
                    <p class="price">₹${item.price}</p>
                </div>
                <div class="quantity-controls">
                    <button onclick="changeQuantity(${index},-1)" class="quantity-btn">-</button>
                    <span>${item.quantity}</span>
                    <button onclick="changeQuantity(${index},1)" class="quantity-btn">+</button>
                </div>
                <button onclick="removeFromCart(${index})" class="remove-btn">
                    <i class="fa fa-trash"></i> Remove
                </button>
            </div>`;
    });

    container.innerHTML = html;
    updateSummary(subtotal);
}

// CHANGE QUANTITY
function changeQuantity(index, change) {
    let cart = JSON.parse(localStorage.getItem('cart')) || [];

    if (cart[index]) {
        cart[index].quantity = Math.max(1, cart[index].quantity + change);
        localStorage.setItem('cart', JSON.stringify(cart));
        displayCartItems();
        updateCartCount();
    }
}

// REMOVE FROM CART
function removeFromCart(index) {
    const cart = JSON.parse(localStorage.getItem('cart')) || [];
    if (!cart[index]) return;

    const name = cart[index].name;

    showConfirmDialog('Remove Item',
        `Are you sure you want to remove "${name}" from your cart?`,
        () => {
            cart.splice(index, 1);
            localStorage.setItem('cart', JSON.stringify(cart));
            displayCartItems();
            updateCartCount();
            showNotification('Removed', `${name} has been removed from cart`, 'info');
        }
    );
}

// UPDATE CART COUNT
function updateCartCount() {
    const element = document.querySelector('.cart-count');
    const cart = JSON.parse(localStorage.getItem('cart')) || [];
    const count = cart.reduce((total, item) => total + item.quantity, 0);

    if (element) element.textContent = count;
}

// UPDATE SUMMARY
function updateSummary(subtotal) {
    const cart = JSON.parse(localStorage.getItem('cart')) || [];
    const deliveryFee = 40;

    const subtotalElement = document.getElementById('subtotal');
    const deliveryElement = document.getElementById('deliveryFee');
    const totalElement = document.getElementById('total');
    const button = document.querySelector('.checkout-btn');

    if (!cart.length) {
        if (subtotalElement) subtotalElement.textContent = '₹0.00';
        if (deliveryElement) deliveryElement.textContent = '₹0.00';
        if (totalElement) totalElement.textContent = '₹0.00';
        if (button) {
            button.disabled = true;
            button.style.cursor = 'not-allowed';
        }
    } else {
        if (subtotalElement) subtotalElement.textContent = `₹${subtotal.toFixed(2)}`;
        if (deliveryElement) deliveryElement.textContent = `₹${deliveryFee.toFixed(2)}`;
        if (totalElement) totalElement.textContent = `₹${(subtotal + deliveryFee).toFixed(2)}`;
        if (button) {
            button.disabled = false;
            button.style.cursor = 'pointer';
        }
    }
}

// PROCEED TO CHECKOUT
async function proceedToCheckout() {
    const cart = JSON.parse(localStorage.getItem('cart')) || [];
    const token = getAuthToken();
    const button = document.querySelector('.checkout-btn');

    if (!cart.length) {
        return showNotification('Error', 'Your cart is empty!', 'error');
    }

    if (!token) {
        return showNotification('Error', 'Please login before checkout.', 'error');
    }

    if (button) button.disabled = true;

    try {
        await loadRazorpay();

        const response = await fetch('https://royal-bites-api.onrender.com/api/payment/create-order', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`
            },
            body: JSON.stringify({
                items: cart.map(item => ({
                    name: item.name,
                    price: Number(item.price),
                    image: item.image,
                    description: item.description,
                    quantity: Number(item.quantity)
                }))
            })
        });

        const data = await response.json();

        if (!response.ok || !data.success || !data.keyId ||
            !data.razorpayOrderId || !data.amount || !data.currency ||
            !data.orderId) {
            throw new Error(data.message || 'Unable to create payment order.');
        }

        const orderDetails = cart.map(item =>
            `${item.name} x${item.quantity}`
        ).join(', ');

        const options = {
            key: data.keyId,
            amount: data.amount,
            currency: data.currency,
            name: 'Royal Bites',
            description: `Order: ${orderDetails}`,
            order_id: data.razorpayOrderId,

            handler: async function(paymentResponse) {
                await handlePaymentSuccess(paymentResponse, data);
            },

            prefill: {
                name: getUserDetail('userName'),
                email: getUserDetail('userEmail'),
                contact: getUserDetail('userPhone')
            },

            theme: { color: '#D4AF37' },

            modal: {
                ondismiss: function() {
                    showNotification('Info', 'Payment cancelled', 'info');
                    if (button) button.disabled = false;
                }
            }
        };

        const rzp = new window.Razorpay(options);

        rzp.on('payment.failed', function(error) {
            console.error('Razorpay payment failed:', error);
            showNotification('Error', 'Payment failed. Please try again.', 'error');
            if (button) button.disabled = false;
        });

        rzp.open();

    } catch (error) {
        console.error('Checkout error:', error);
        showNotification('Error', error.message || 'Unable to start checkout.', 'error');
        if (button) button.disabled = false;
    }
}

// VERIFY PAYMENT AND SAVE ORDER
async function handlePaymentSuccess(response, createdOrder) {
    try {
        const token = getAuthToken();
        if (!token) throw new Error('Login session not found.');

        const verificationResponse = await fetch('https://royal-bites-api.onrender.com/api/payment/verify', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`
            },
            body: JSON.stringify({
                razorpay_order_id: response.razorpay_order_id,
                razorpay_payment_id: response.razorpay_payment_id,
                razorpay_signature: response.razorpay_signature
            })
        });

        const result = await verificationResponse.json();

        if (!verificationResponse.ok || !result.success) {
            throw new Error(result.message || 'Payment verification failed.');
        }

        const cart = JSON.parse(localStorage.getItem('cart')) || [];
        const subtotal = cart.reduce(
            (total, item) => total + Number(item.price) * Number(item.quantity), 0
        );

        const order = {
            orderId: createdOrder.orderId,
            items: cart,
            paymentId: response.razorpay_payment_id,
            date: new Date().toISOString(),
            status: 'Processing',
            subtotal,
            deliveryFee: 40,
            total: subtotal + 40,
            paymentMethod: 'Razorpay'
        };

        sessionStorage.setItem('orderDetails', JSON.stringify(order));
        localStorage.removeItem('cart');

        showNotification('Success!', `Order placed successfully! Order ID: ${createdOrder.orderId}`, 'success');

        displayCartItems();
        updateCartCount();

        setTimeout(() => {
            window.location.href = 'order-success.html';
        }, 2000);

    } catch (error) {
        console.error('Payment verification error:', error);
        showNotification('Error',
            'Payment verification could not be completed. Please contact support before attempting another payment.',
            'error');
    }
}

// INITIALIZE CART
document.addEventListener('DOMContentLoaded', () => {
    displayCartItems();
    updateCartCount();
});

// NOTIFICATION STYLES
const style = document.createElement('style');
style.textContent = `
.add-cart-notification {
    position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);
    background:#111;color:#F7F2E8;padding:20px 30px;border-radius:10px;
    box-shadow:0 4px 20px rgba(212,175,55,.2);z-index:1000;
    border:2px solid #D4AF37;animation:fadeIn .3s ease;
}
.notification-content{display:flex;align-items:center;gap:10px}
.notification-content i{color:#D4AF37;font-size:24px}
.notification-content p{margin:0;color:#F7F2E8;font-size:16px}
@keyframes fadeIn{
    from{opacity:0;transform:translate(-50%,-40%)}
    to{opacity:1;transform:translate(-50%,-50%)}
}
.fade-out{animation:fadeOut .3s ease forwards}
@keyframes fadeOut{
    from{opacity:1;transform:translate(-50%,-50%)}
    to{opacity:0;transform:translate(-50%,-60%)}
}`;
document.head.appendChild(style);

// NOTIFICATION POPUP
function showNotification(title, message, type = 'success') {
    const notification = document.createElement('div');
    notification.className = `notification-toast ${type}`;

    notification.innerHTML = `
        <div class="notification-content" style="
            background:#111;color:#F7F2E8;padding:20px 30px;
            border-radius:10px;box-shadow:0 4px 20px rgba(212,175,55,.2);
            border:2px solid #D4AF37;display:flex;align-items:center;
            gap:15px;min-width:300px;">
            <i class="fa ${
                type === 'success' ? 'fa-check-circle' :
                type === 'error' ? 'fa-times-circle' : 'fa-info-circle'
            }" style="color:#D4AF37;font-size:24px;"></i>
            <div style="flex:1">
                <h4 style="margin:0;color:#D4AF37;font-size:18px">${title}</h4>
                <p style="margin:5px 0 0;color:#F7F2E8;font-size:16px">${message}</p>
            </div>
        </div>`;

    notification.style.cssText = `
        position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);
        z-index:10000;animation:fadeIn .3s ease,fadeOut .3s ease 2.7s forwards;`;

    const notificationStyle = document.createElement('style');
    notificationStyle.textContent = `
        @keyframes fadeIn{
            from{opacity:0;transform:translate(-50%,-40%)}
            to{opacity:1;transform:translate(-50%,-50%)}
        }
        @keyframes fadeOut{
            from{opacity:1;transform:translate(-50%,-50%)}
            to{opacity:0;transform:translate(-50%,-60%)}
        }`;
    document.head.appendChild(notificationStyle);

    const backdrop = document.createElement('div');
    backdrop.style.cssText = `
        position:fixed;inset:0;background:rgba(0,0,0,.75);
        backdrop-filter:blur(4px);z-index:9999;opacity:0;
        transition:opacity .3s ease;`;

    document.body.appendChild(backdrop);
    document.body.appendChild(notification);

    setTimeout(() => backdrop.style.opacity = '1', 0);

    setTimeout(() => {
        backdrop.style.opacity = '0';
        setTimeout(() => {
            backdrop.remove();
            notification.remove();
            notificationStyle.remove();
        }, 300);
    }, 3000);
}

// CONFIRMATION DIALOG
function showConfirmDialog(title, message, onConfirm) {
    const backdrop = document.createElement('div');
    backdrop.className = 'confirm-dialog-backdrop';
    backdrop.style.cssText = `
        position:fixed;inset:0;background:rgba(0,0,0,.75);
        backdrop-filter:blur(4px);display:flex;align-items:center;
        justify-content:center;z-index:10000;opacity:0;
        transition:opacity .3s ease;`;

    const dialog = document.createElement('div');
    dialog.style.cssText = `
        background:#111;color:#F7F2E8;padding:30px;
        border:1px solid #D4AF37;border-radius:15px;
        box-shadow:0 8px 30px rgba(212,175,55,.2);
        max-width:400px;width:90%;text-align:center;
        transform:scale(.9);transition:transform .3s ease;`;

    dialog.innerHTML = `
        <h3 style="margin:0 0 15px;color:#D4AF37;font-size:24px">${title}</h3>
        <p style="margin:0 0 25px;color:#F7F2E8;font-size:16px;line-height:1.6">${message}</p>
        <div style="display:flex;justify-content:center;gap:15px">
            <button onclick="this.closest('.confirm-dialog-backdrop').remove()"
                style="padding:10px 25px;border:1px solid #D4AF37;border-radius:8px;
                background:transparent;color:#D4AF37;cursor:pointer;font-size:16px;">
                Cancel
            </button>
            <button id="confirmBtn"
                style="padding:10px 25px;border:1px solid #D4AF37;border-radius:8px;
                background:linear-gradient(135deg,#D4AF37,#F1D889);
                color:#080808;cursor:pointer;font-size:16px;font-weight:700;">
                Remove
            </button>
        </div>`;

    backdrop.appendChild(dialog);
    document.body.appendChild(backdrop);

    setTimeout(() => {
        backdrop.style.opacity = '1';
        dialog.style.transform = 'scale(1)';
    }, 0);

    const buttons = dialog.querySelectorAll('button');

    buttons.forEach(button => {
        button.onmouseover = () => {
            button.style.background = button.id === 'confirmBtn'
                ? '#F1D889' : '#D4AF37';
            button.style.color = '#080808';
        };

        button.onmouseout = () => {
            button.style.background = button.id === 'confirmBtn'
                ? 'linear-gradient(135deg,#D4AF37,#F1D889)'
                : 'transparent';
            button.style.color = button.id === 'confirmBtn'
                ? '#080808' : '#D4AF37';
        };
    });

    document.getElementById('confirmBtn').onclick = () => {
        dialog.style.transform = 'scale(.9)';
        backdrop.style.opacity = '0';
        setTimeout(() => {
            backdrop.remove();
            onConfirm();
        }, 300);
    };
}
